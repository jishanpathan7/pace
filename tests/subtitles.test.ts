import { describe, expect, it } from 'vitest';
import { ASR_RATE, decodePcm16, encodePcm16, resample, rms } from '@/lib/subtitles/audio';
import { captionTracks, needsGeneratedSubtitles } from '@/lib/subtitles/captions';
import {
  CueStore,
  cleanText,
  cuesFromSegments,
  isRepetitive,
  scheduleLate,
  splitCue,
  visibleText,
} from '@/lib/subtitles/cues';
import { PhraseSegmenter, type Chunk } from '@/lib/subtitles/segmenter';

/** "Speech": a 220 Hz tone. "Pause": silence. */
const tone = (sec: number, amp = 0.2) =>
  Float32Array.from({ length: Math.round(sec * ASR_RATE) }, (_, i) => amp * Math.sin((2 * Math.PI * 220 * i) / ASR_RATE));
const silence = (sec: number) => new Float32Array(Math.round(sec * ASR_RATE));
const concat = (...parts: Float32Array[]) => {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

/** Feeds audio in ~85 ms blocks, as the capture does, with matching video times. */
function feed(seg: PhraseSegmenter, audio: Float32Array, startTime: number, rate = 1): Chunk[] {
  const out: Chunk[] = [];
  const block = 1365;
  for (let i = 0; i < audio.length; i += block) {
    const piece = audio.subarray(i, Math.min(i + block, audio.length));
    const mediaEnd = startTime + ((i + piece.length) / ASR_RATE) * rate;
    out.push(...seg.push(piece, mediaEnd, rate));
  }
  return out;
}
const seconds = (c: Chunk) => c.audio.length / ASR_RATE;

describe('caption detection', () => {
  it('reads YouTube caption tracks', () => {
    const tracks = captionTracks({
      captions: {
        playerCaptionsTracklistRenderer: {
          captionTracks: [{ languageCode: 'hi', kind: 'asr' }, { languageCode: 'en' }, { kind: 'asr' }],
        },
      },
    });
    expect(tracks).toEqual([
      { languageCode: 'hi', kind: 'asr' },
      { languageCode: 'en', kind: 'manual' },
    ]);
  });

  it('generates subtitles only when YouTube has no captions at all', () => {
    expect(needsGeneratedSubtitles(captionTracks({}))).toBe(true);
    expect(needsGeneratedSubtitles(captionTracks(undefined))).toBe(true);
    // Any track, even auto-captions in another language: YouTube can translate it itself.
    expect(needsGeneratedSubtitles([{ languageCode: 'ja', kind: 'asr' }])).toBe(false);
  });
});

describe('audio helpers', () => {
  it('resamples 48 kHz to 16 kHz', () => {
    const input = Float32Array.from({ length: 4800 }, (_, i) => i / 4800);
    const out = resample(input, 48_000, ASR_RATE);
    expect(out.length).toBe(1600);
    expect(out[0]).toBeCloseTo(0);
    expect(out[800]).toBeCloseTo(0.5, 3);
  });

  it('resamples 44.1 kHz (non-integer ratio) and passes 16 kHz through', () => {
    expect(resample(new Float32Array(44_100), 44_100, ASR_RATE).length).toBe(ASR_RATE);
    const same = new Float32Array([0.1, 0.2]);
    expect(resample(same, ASR_RATE, ASR_RATE)).toEqual(same);
  });

  it('round-trips PCM16 through base64', () => {
    const audio = Float32Array.from([0, 0.5, -0.5, 1, -1, 1.7, -3]);
    const back = decodePcm16(encodePcm16(audio));
    expect(back.length).toBe(audio.length);
    const clipped = [0, 0.5, -0.5, 1, -1, 1, -1];
    back.forEach((x, i) => expect(Math.abs(x - clipped[i]!)).toBeLessThan(1 / 16_000));
  });

  it('measures loudness', () => {
    expect(rms(silence(0.1))).toBe(0);
    expect(rms(tone(1, 0.2))).toBeCloseTo(0.2 / Math.SQRT2, 2);
    expect(rms(new Float32Array(0))).toBe(0);
  });
});

describe('phrase segmenter', () => {
  it('ends a phrase at a pause, stamped with its video time', () => {
    const seg = new PhraseSegmenter();
    const chunks = feed(seg, concat(tone(2), silence(0.5), tone(2)), 30);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.mediaStart).toBeCloseTo(30, 1);
    expect(seconds(chunks[0]!)).toBeGreaterThan(2);
    expect(seconds(chunks[0]!)).toBeLessThan(2.6);
    // The second phrase is still open, and starts where the first ended.
    const rest = seg.flush();
    expect(rest).toHaveLength(1);
    expect(rest[0]!.mediaStart).toBeCloseTo(30 + seconds(chunks[0]!), 3);
  });

  it('does not cut before the minimum length', () => {
    const chunks = feed(new PhraseSegmenter(), concat(tone(0.6), silence(0.4), tone(0.6)), 0);
    expect(chunks).toHaveLength(0);
  });

  it('cuts continuous speech by the maximum length', () => {
    const chunks = feed(new PhraseSegmenter(), tone(13), 0);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    for (const c of chunks) expect(seconds(c)).toBeLessThanOrEqual(6.1);
    // Chunks follow each other on the timeline without gaps.
    expect(chunks[1]!.mediaStart).toBeCloseTo(chunks[0]!.mediaStart + seconds(chunks[0]!), 3);
  });

  it('maps audio to video time at faster playback', () => {
    const seg = new PhraseSegmenter();
    feed(seg, tone(2), 100, 2);
    const [c] = seg.flush();
    expect(c!.rate).toBe(2);
    expect(c!.mediaStart).toBeCloseTo(100, 1);
    // 2 s of audio at 2× covered 4 s of video; the next phrase starts there.
    feed(seg, tone(1.2), 104, 2);
    expect(seg.flush()[0]!.mediaStart).toBeCloseTo(104, 1);
  });

  it('ends the phrase at a seek, so it never spans a jump', () => {
    const seg = new PhraseSegmenter();
    const before = feed(seg, tone(2), 10);
    const after = feed(seg, tone(0.2), 50);
    expect(before).toHaveLength(0);
    expect(after).toHaveLength(1);
    expect(after[0]!.mediaStart).toBeCloseTo(10, 1);
    expect(seg.flush()).toHaveLength(0); // 0.2 s after the seek: too short, skipped
  });

  it('ends the phrase when the rate changes', () => {
    const seg = new PhraseSegmenter();
    feed(seg, tone(1.5), 0, 1);
    const out = feed(seg, tone(1.5), 1.5, 1.5);
    expect(out).toHaveLength(1);
    expect(out[0]!.rate).toBe(1);
    expect(seg.flush()[0]!.rate).toBe(1.5);
  });

  it('skips silence and very short leftovers', () => {
    expect(feed(new PhraseSegmenter(), silence(8), 0)).toHaveLength(0);
    const seg = new PhraseSegmenter();
    feed(seg, tone(0.5), 0);
    expect(seg.flush()).toHaveLength(0);
  });
});

describe('subtitle text', () => {
  it('drops non-speech labels and known hallucinations', () => {
    for (const t of ['[Music]', '(upbeat music)', '♪', '  ', 'Thanks for watching!', 'Subtitles by the Amara.org community', 'Subscribe', 'Please subscribe!']) {
      expect(cleanText(t)).toBe('');
    }
    expect(cleanText('  Music is   my life. ')).toBe('Music is my life.');
    expect(cleanText('Thank you, doctor.')).toBe('Thank you, doctor.');
    expect(cleanText('Subscribe to the newsletter for updates.')).toBe('Subscribe to the newsletter for updates.');
  });

  it('collapses a word looped three or more times, but keeps real doubles', () => {
    expect(cleanText("this year's annual annual annual annual")).toBe("this year's annual");
    expect(cleanText('No, no, no, no!')).toBe('No!');
    expect(cleanText('It was very very good.')).toBe('It was very very good.');
  });

  it('drops looping output', () => {
    const loop = 'one who is the one who is the one who is the one who is the one who is the one who';
    expect(isRepetitive(loop)).toBe(true);
    expect(cleanText(loop)).toBe('');
    expect(isRepetitive('We want to know if we are doing some spiritual practice in the right direction or not')).toBe(false);
    expect(isRepetitive('no no no')).toBe(false); // too short to judge
  });

  it('splits long lines and shares the time', () => {
    const text = 'word '.repeat(40).trim(); // 199 chars
    const parts = splitCue({ start: 10, end: 16, text });
    expect(parts.length).toBe(3);
    for (const p of parts) expect(p.text.length).toBeLessThanOrEqual(84);
    expect(parts[0]!.start).toBe(10);
    expect(parts.at(-1)!.end).toBeCloseTo(16);
    expect(parts[1]!.start).toBeCloseTo(parts[0]!.end);
  });
});

describe('cues on the video timeline', () => {
  it('maps segment times with the chunk start and playback rate', () => {
    const cues = cuesFromSegments(
      [
        { start: 0, end: 1.5, text: ' Hello there. ' },
        { start: 1.5, end: null, text: 'How are you?' },
        { start: 2, end: 2.1, text: '[Music]' },
      ],
      { mediaStart: 20, rate: 2, durationSec: 3 },
    );
    expect(cues).toEqual([
      { start: 20, end: 23, text: 'Hello there.' },
      { start: 23, end: 26, text: 'How are you?' }, // open end = end of the chunk
    ]);
  });

  it('gives very short segments a readable minimum duration', () => {
    const [c] = cuesFromSegments([{ start: 1, end: 1.1, text: 'Yes.' }], { mediaStart: 0, rate: 1, durationSec: 4 });
    expect(c!.end - c!.start).toBeCloseTo(0.8);
  });

  it('finds the cue at a time, and replaces a re-transcribed range', () => {
    const store = new CueStore();
    store.add([
      { start: 0, end: 2, text: 'a' },
      { start: 2, end: 4, text: 'b' },
    ]);
    expect(store.at(1)?.text).toBe('a');
    expect(store.at(2)?.text).toBe('b');
    expect(store.at(4)).toBeNull();
    store.add([{ start: 1.5, end: 3.5, text: 'c' }]);
    expect(store.size).toBe(1);
    expect(store.at(3)?.text).toBe('c');
  });

  it('remembers which ranges were transcribed', () => {
    const store = new CueStore();
    store.markCovered(10, 15);
    store.markCovered(15.1, 20);
    expect(store.covered(11, 19)).toBe(true);
    expect(store.covered(9, 12)).toBe(false);
    expect(store.covered(19, 22)).toBe(false);
    store.clear();
    expect(store.covered(11, 12)).toBe(false);
  });

  it('shows late cues at once, keeping their order and length', () => {
    const cues = [
      { start: 10, end: 12, text: 'first' },
      { start: 12, end: 13, text: 'second' },
    ];
    expect(scheduleLate(cues, 9)).toEqual([]); // still ahead: shown on time
    const late = scheduleLate(cues, 14);
    expect(late).toEqual([
      { start: 14, end: 16, text: 'first' },
      { start: 16, end: 17, text: 'second' },
    ]);
    const store = new CueStore();
    store.add(cues);
    expect(visibleText(store, late, 15)).toBe('first');
    expect(visibleText(store, late, 16.5)).toBe('second');
    expect(visibleText(store, late, 11)).toBe('first'); // seeking back: the true time
    expect(visibleText(store, late, 18)).toBeNull();
  });
});

describe('spoken language', () => {
  it('locks the majority guess after three phrases', async () => {
    const { lockedLanguage } = await import('@/lib/subtitles/captions');
    expect(lockedLanguage(['hi', 'ur'])).toBeNull();
    expect(lockedLanguage(['ur', 'hi', 'hi'])).toBe('hi');
    expect(lockedLanguage(['es'], 1)).toBe('es');
  });

  it('does not lock while the guesses are scattered', async () => {
    const { lockedLanguage } = await import('@/lib/subtitles/captions');
    expect(lockedLanguage(['el', 'sv', 'sw'])).toBeNull(); // seen on a Swahili video
    expect(lockedLanguage(['el', 'sv', 'sw', 'el'])).toBeNull(); // 2 of 4 is not a majority
    expect(lockedLanguage(['el', 'sv', 'sw', 'el', 'el'])).toBe('el');
  });
});

describe('interim transcription', () => {
  it('peeks at the open phrase without consuming it', () => {
    const seg = new PhraseSegmenter();
    expect(seg.openStart).toBeNull();
    feed(seg, tone(0.6), 5);
    expect(seg.peek()).toBeNull(); // under 1 s: too little to transcribe
    feed(seg, tone(0.8), 5.6);
    const open = seg.peek();
    expect(open && open.audio.length / ASR_RATE).toBeCloseTo(1.4, 1);
    expect(open!.mediaStart).toBeCloseTo(5, 1);
    expect(seg.openStart).toBeCloseTo(5, 1);
    // Peeking changed nothing: the final phrase still has all of it.
    expect(seg.flush()[0]!.audio.length).toBe(open!.audio.length);
    expect(seg.openStart).toBeNull();
  });
});

describe('what is on screen', () => {
  it('prefers a cue on time, then the phrase being spoken, then a late cue', () => {
    const store = new CueStore();
    store.add([{ start: 0, end: 2, text: 'on time' }]);
    const late = [{ start: 5, end: 8, text: 'late' }];
    expect(visibleText(store, late, 1, 'speaking now')).toBe('on time');
    expect(visibleText(store, late, 6, 'speaking now')).toBe('speaking now');
    expect(visibleText(store, late, 6, null)).toBe('late');
    expect(visibleText(store, late, 9, null)).toBeNull();
  });
});

describe('long live streams', () => {
  it('forgets cues and covered time older than the cut-off', () => {
    const store = new CueStore();
    store.add([
      { start: 0, end: 2, text: 'old' },
      { start: 100, end: 103, text: 'recent' },
    ]);
    store.markCovered(0, 2);
    store.markCovered(100, 103);
    store.prune(50);
    expect(store.size).toBe(1);
    expect(store.at(1)).toBeNull();
    expect(store.at(101)?.text).toBe('recent');
    expect(store.covered(0, 2)).toBe(false); // heard again after a far seek back: transcribed again
    expect(store.covered(100, 103)).toBe(true);
  });

  it('keeps a cue that is still on screen at the cut-off', () => {
    const store = new CueStore();
    store.add([{ start: 48, end: 52, text: 'spanning' }]);
    store.prune(50);
    expect(store.at(51)?.text).toBe('spanning');
  });
});

describe("YouTube's own captions on screen", () => {
  it('is detected only when a caption segment has text', async () => {
    const { youtubeCaptionsShowing } = await import('@/lib/subtitles/captions');
    const player = document.createElement('div');
    expect(youtubeCaptionsShowing(player)).toBe(false);
    player.innerHTML = '<div class="ytp-caption-window-container"><span class="ytp-caption-segment"> </span></div>';
    expect(youtubeCaptionsShowing(player)).toBe(false); // empty window between lines
    player.querySelector('.ytp-caption-segment')!.textContent = 'live caption';
    expect(youtubeCaptionsShowing(player)).toBe(true);
  });
});
