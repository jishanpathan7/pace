import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { languageName } from '@/lib/language';
import { listen, type PageToContent } from '@/lib/messages';
import { ASR_RATE, encodePcm16, resample } from '@/lib/subtitles/audio';
import { lockedLanguage, youtubeCaptionsShowing, type CaptionTrack } from '@/lib/subtitles/captions';
import { loadSubtitlesEnabled, shouldGenerateSubtitles, watchSubtitlesEnabled } from '@/lib/subtitles/enabled';
import { cleanText, CueStore, cuesFromSegments, MAX_CUE_CHARS, scheduleLate, visibleText, type Cue } from '@/lib/subtitles/cues';
import { isSpeechModel, type SpeechModel, type SubsProgress, type SubsRequest, type SubsResponse } from '@/lib/subtitles/messages';
import { createSubtitleOverlay } from '@/lib/subtitles/overlay';
import { PhraseSegmenter, type Chunk } from '@/lib/subtitles/segmenter';
import { DEFAULT_SUBTITLE_STYLE, loadSubtitleStyle, saveSubtitleStyle, watchSubtitleStyle } from '@/lib/subtitles/style';

/** Chunks waiting for the model. If the model falls behind, the oldest are dropped. */
const MAX_QUEUE = 3;
/** While a phrase is still being spoken, transcribe it so far this often (GPU only), to cut the delay. */
const INTERIM_EVERY_MS = 1000;
/** Cues older than this (video seconds behind now) are forgotten, so a long live stream cannot grow memory. */
const KEEP_SEC = 30 * 60;
/** Caps for the debug measurements, for the same reason. */
const MAX_SAMPLES = 500;

/**
 * English subtitles for videos that have no captions, when the user turned
 * them on in the popup (off by default). Captures the video element's own
 * audio (no extra permission), cuts it into phrases, has the offscreen speech model transcribe and translate them, and
 * draws the result over the player in sync with the video's time.
 * Isolated world: it needs runtime messaging; caption info arrives from the
 * page script in the same "context" message the bridge receives.
 */
export default defineContentScript({
  matches: ['https://www.youtube.com/*'],
  runAt: 'document_start',
  main() {
    // For testing on videos that do have captions: localStorage['pace-subtitles'] = 'force'.
    const force = () => localStorage.getItem('pace-subtitles') === 'force';
    // For comparing models: localStorage['pace-subtitles-model'] = 'small'. Default: base.
    const model = (): SpeechModel => {
      const m = localStorage.getItem('pace-subtitles-model');
      return isSpeechModel(m) ? m : 'base';
    };
    const store = new CueStore();
    const segmenter = new PhraseSegmenter();
    // Look and position come from the popup (Subtitles settings) and from dragging the text on the video.
    let style = DEFAULT_SUBTITLE_STYLE;
    const overlay = createSubtitleOverlay(style, (position) => {
      style = { ...style, position };
      void saveSubtitleStyle(style);
    });
    void loadSubtitleStyle().then((s) => {
      style = s;
      overlay.setStyle(s);
    });
    watchSubtitleStyle((s) => {
      style = s;
      overlay.setStyle(s);
    });
    let late: Cue[] = [];
    let videoId: string | null = null;
    let active = false;
    /** The user's switch (popup), and the open video's caption tracks (null = not known yet). */
    let enabled = false;
    let tracks: readonly CaptionTrack[] | null = null;
    const update = () => setActive(shouldGenerateSubtitles(enabled, force(), tracks));
    void loadSubtitlesEnabled().then((on) => {
      enabled = on;
      update();
    });
    watchSubtitlesEnabled((on) => {
      enabled = on;
      update();
    });
    /** Spoken language, fixed after a few phrases (votes); until then each phrase detects its own. */
    let language: string | null = null;
    const votes: string[] = [];
    let modelStatus = 'Loading speech model…';
    let firstCueShown = false;
    type Job = { chunk: Chunk; capturedAt: number; videoId: string; interim: boolean };
    let queue: Job[] = [];
    /** At most one early transcription of the open phrase waits; final phrases go first. */
    let pendingInterim: Job | null = null;
    /** Text of the phrase still being spoken, until its final transcription arrives. */
    let interim: { mediaStart: number; text: string } | null = null;
    let lastInterimAt = 0;
    /** Phrases (by start time) that already showed text, for the delay measurement. */
    const shownPhrases = new Set<number>();
    let working = false;
    let stats = { chunks: 0, dropped: 0, lastMs: 0, lastLatency: 0, device: '' };
    let blocks = 0;
    const lags: number[] = [];
    /** Last phrases and what came back, for debugging (data-log on the overlay). */
    const log: string[] = [];
    let enqueued = 0;
    let live = false;

    let audio: { ctx: AudioContext; video: HTMLVideoElement; track: MediaStreamTrack; nodes: AudioNode[] } | null = null;

    const surface = () => {
      const player = document.querySelector<HTMLElement>('#movie_player');
      return { player, video: player?.querySelector('video') ?? null };
    };

    function stopCapture(): void {
      if (!audio) return;
      for (const n of audio.nodes) n.disconnect();
      audio.track.stop();
      void audio.ctx.close();
      audio = null;
    }

    function startCapture(video: HTMLVideoElement, player: HTMLElement): void {
      if (audio && audio.video === video && audio.track.readyState === 'live') return;
      stopCapture();
      const stream = (video as HTMLVideoElement & { captureStream(): MediaStream }).captureStream();
      const track = stream.getAudioTracks()[0];
      if (!track) return; // no audio yet; the render loop retries
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(new MediaStream([track]));
      // Deprecated but simple, and needs no extra module file. Mono: channels are mixed down.
      const proc = ctx.createScriptProcessor(4096, 1, 1);
      proc.onaudioprocess = (e) => {
        blocks++;
        if (video.paused || player.classList.contains('ad-showing')) return;
        const block = resample(e.inputBuffer.getChannelData(0), ctx.sampleRate, ASR_RATE);
        for (const chunk of segmenter.push(block, video.currentTime, video.playbackRate)) enqueue(chunk);
        maybeInterim();
      };
      source.connect(proc);
      proc.connect(ctx.destination); // required for the callback to run; its output is silence
      audio = { ctx, video, track, nodes: [source, proc] };
      if (ctx.state === 'suspended') void ctx.resume();
    }

    function enqueue(chunk: Chunk): void {
      const end = chunk.mediaStart + (chunk.audio.length / ASR_RATE) * chunk.rate;
      if (!videoId || store.covered(chunk.mediaStart, end)) return; // heard before (seeked back)
      queue.push({ chunk, capturedAt: performance.now(), videoId, interim: false });
      enqueued++;
      while (queue.length > MAX_QUEUE) {
        queue.shift();
        stats.dropped++;
      }
      void work();
    }

    function maybeInterim(): void {
      // The CPU fallback is too slow to transcribe everything twice.
      if (working || queue.length > 0 || pendingInterim || stats.device === 'wasm' || !videoId) return;
      const now = performance.now();
      if (now - lastInterimAt < INTERIM_EVERY_MS) return;
      const open = segmenter.peek(1);
      if (!open || store.covered(open.mediaStart, open.mediaStart + (open.audio.length / ASR_RATE) * open.rate)) return;
      lastInterimAt = now;
      pendingInterim = { chunk: open, capturedAt: now, videoId, interim: true };
      void work();
    }

    /** First time a phrase shows any text: how far behind its first words (video seconds). */
    function noteShown(phraseStart: number): void {
      const key = Math.round(phraseStart * 100);
      if (shownPhrases.has(key)) return;
      shownPhrases.add(key);
      lags.push(Math.max(0, (surface().video?.currentTime ?? 0) - phraseStart));
      if (lags.length > MAX_SAMPLES) lags.shift();
      if (shownPhrases.size > MAX_SAMPLES) shownPhrases.clear();
    }

    function nextJob(): Job | null {
      const job = queue.shift() ?? pendingInterim;
      if (job === pendingInterim) pendingInterim = null;
      return job ?? null;
    }

    async function work(): Promise<void> {
      if (working) return;
      working = true;
      try {
        for (let job = nextJob(); job && active; job = nextJob()) {
          const { chunk, capturedAt } = job;
          const request: SubsRequest = { type: 'subs:transcribe', model: model(), audio: encodePcm16(chunk.audio), language };
          const res = (await browser.runtime.sendMessage(request).catch((e: unknown) => ({
            ok: false,
            error: String(e),
          }))) as SubsResponse;
          if (job.videoId !== videoId) continue; // the user moved on
          if (!res.ok) {
            modelStatus = 'Subtitles unavailable';
            console.warn('[Pace subtitles]', res.error);
            continue;
          }
          if (!('segments' in res)) continue;
          if (job.interim) {
            // Still the phrase being spoken? (Its final version may have been cut meanwhile.)
            if (segmenter.openStart === null || Math.abs(segmenter.openStart - chunk.mediaStart) > 0.01) continue;
            let text = res.segments.map((x) => cleanText(x.text)).filter(Boolean).join(' ');
            // Long phrase: show its newest words.
            while (text.length > MAX_CUE_CHARS && text.includes(' ')) text = text.slice(text.indexOf(' ') + 1);
            if (!text) continue;
            interim = { mediaStart: chunk.mediaStart, text };
            noteShown(chunk.mediaStart);
            continue;
          }
          log.push(`${chunk.mediaStart.toFixed(1)}+${(chunk.audio.length / ASR_RATE).toFixed(1)}s ${res.ms}ms ${res.language}: ${res.segments.map((x) => x.text.trim()).join(' | ').slice(0, 120)}`);
          if (log.length > 40) log.shift();
          if (!language) {
            votes.push(res.language);
            language = lockedLanguage(votes);
          }
          const durationSec = chunk.audio.length / ASR_RATE;
          const cues = cuesFromSegments(res.segments, { ...chunk, durationSec });
          store.add(cues);
          store.markCovered(chunk.mediaStart, chunk.mediaStart + durationSec * chunk.rate);
          const now = surface().video?.currentTime ?? 0;
          const shifted = scheduleLate(cues, now);
          late = [...late.filter((c) => c.end > now), ...shifted];
          if (interim && Math.abs(interim.mediaStart - chunk.mediaStart) < 0.01) interim = null;
          if (cues.length > 0) noteShown(chunk.mediaStart);
          stats = { ...stats, chunks: stats.chunks + 1, lastMs: res.ms, lastLatency: Math.round(performance.now() - capturedAt), device: res.device };
        }
      } finally {
        working = false;
      }
    }

    function reset(): void {
      segmenter.flush();
      store.clear();
      late = [];
      queue = [];
      pendingInterim = null;
      interim = null;
      shownPhrases.clear();
      language = null;
      votes.length = 0;
      firstCueShown = false;
      lags.length = 0;
      overlay.clearText();
    }

    function setActive(on: boolean): void {
      if (on === active) return;
      active = on;
      if (on) {
        browser.runtime
          .sendMessage({ type: 'subs:warmup', model: model() } satisfies SubsRequest)
          .then((res: SubsResponse) => {
            if (res.ok) modelStatus = 'Listening…';
            else modelStatus = 'Subtitles unavailable';
          })
          .catch(() => undefined);
        requestAnimationFrame(frame);
      } else {
        stopCapture();
        // Phrases still waiting would load the model again; the user turned subtitles off.
        segmenter.flush();
        queue = [];
        pendingInterim = null;
        interim = null;
        overlay.remove();
      }
    }

    /** Pause: the phrase so far is transcribed; what is on screen stays (video time stands still). */
    function onPause(): void {
      for (const chunk of segmenter.flush()) enqueue(chunk);
    }

    /** Seek: late and interim lines belong to the old position, so they go at once. */
    function onSeek(): void {
      for (const chunk of segmenter.flush()) enqueue(chunk);
      late = [];
      interim = null;
      pendingInterim = null;
      overlay.clearText();
    }

    let lastPrune = 0;

    function frame(): void {
      if (!active) return;
      const { player, video } = surface();
      if (player && video) {
        startCapture(video, player);
        overlay.layout(player);
        if (performance.now() - lastPrune > 5000) {
          lastPrune = performance.now();
          store.prune(video.currentTime - KEEP_SEC);
        }
        const ad = player.classList.contains('ad-showing');
        // YouTube's own captions on screen (e.g. live captions): never draw a second set.
        const hidden = ad || youtubeCaptionsShowing(player);
        const text = hidden ? null : visibleText(store, late, video.currentTime, interim?.text);
        if (text) firstCueShown = true;
        overlay.setText(text);
        const spoken = language ?? votes.at(-1);
        const lang = spoken && spoken !== 'en' ? ` · ${languageName(spoken, 'en')} → English` : '';
        overlay.setStatus(firstCueShown || hidden ? null : `Pace subtitles · ${modelStatus}${lang}`);
        const d = overlay.host.dataset;
        d.cues = String(store.size);
        d.language = language ?? '';
        d.device = stats.device;
        d.chunks = String(stats.chunks);
        d.dropped = String(stats.dropped);
        d.inferenceMs = String(stats.lastMs);
        d.latencyMs = String(stats.lastLatency);
        d.blocks = String(blocks);
        const sorted = [...lags].sort((a, b) => a - b);
        d.lagMedian = sorted.length ? sorted[sorted.length >> 1]!.toFixed(2) : '';
        d.lagMax = sorted.length ? sorted.at(-1)!.toFixed(2) : '';
        d.log = log.join('\n');
        d.enqueued = String(enqueued);
        d.audio = audio ? `${audio.ctx.state}/${audio.track.readyState}/${audio.ctx.sampleRate}` : 'none';
        d.live = String(live);
        d.youtubeCaptions = String(hidden && !ad);
      }
      requestAnimationFrame(frame);
    }

    listen<PageToContent>('to-content', (msg) => {
      if (msg.type !== 'context' || typeof msg.ctx?.videoId !== 'string') return;
      if (msg.ctx.videoId !== videoId) {
        reset();
        videoId = msg.ctx.videoId;
      }
      live = msg.ctx.isLive === true;
      tracks = Array.isArray(msg.captions) ? msg.captions : null;
      // Live streams too: cues are stamped with the stream's own media time, which only moves forward
      // (rewinding in the live buffer is a normal seek).
      update();
    });

    browser.runtime.onMessage.addListener((msg: SubsProgress) => {
      if (msg?.type !== 'subs:progress') return;
      if (msg.status === 'loading' && msg.fraction !== null) {
        modelStatus = `Loading speech model ${Math.round(msg.fraction * 100)}%`;
      } else if (msg.status === 'ready') modelStatus = 'Listening…';
      else if (msg.status === 'error') modelStatus = 'Subtitles unavailable';
    });

    document.addEventListener('seeking', onSeek, true);
    document.addEventListener('pause', onPause, true);
  },
});
