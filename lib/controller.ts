import { primaryLanguage, userLanguages } from './language';
import { isMusicVideo, resolveSpeed, type Decision, type VideoContext } from './rules';
import type { Settings } from './settings';
import { savedFromProgress } from './stats';

/** The subset of YouTube's player element API (#movie_player) we use. */
export interface PlayerApi {
  getVideoData?(): { video_id?: string; author?: string; isLive?: boolean } | undefined;
  getPlayerResponse?(): PlayerResponse | undefined;
  setPlaybackRate?(rate: number): void;
  /** Undocumented: the audio track playing now, as a minified object. Read it only via selectedAudioTrackId. */
  getAudioTrack?(): unknown;
}

/** One audio track of a video with several (the original, creator dubs, YouTube's auto-dubs). */
export interface AudioTrack {
  /** Starts with the track's language: "hi.4", "en-US.10". */
  id?: string;
  /** The track YouTube starts playing for this viewer. */
  audioIsDefault?: boolean;
}

export interface PlayerResponse {
  videoDetails?: { videoId?: string; channelId?: string; author?: string; isLive?: boolean; lengthSeconds?: string };
  microformat?: { playerMicroformatRenderer?: { category?: string } };
  captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: { languageCode?: string; kind?: string }[] } };
  streamingData?: { adaptiveFormats?: { audioTrack?: AudioTrack }[] };
}

export type PlayerElement = HTMLElement & PlayerApi;

export interface Surface {
  player: PlayerElement | null;
  video: HTMLVideoElement | null;
  isShort: boolean;
  /** Video id from the page address. Used only if YouTube's player API is gone. */
  urlVideoId: string | null;
}

export interface ControllerUi {
  /** Suggest mode: offer speeds; call onPick with the chosen one. */
  suggest(host: HTMLElement, decision: Decision, onPick: (speed: number) => void): void;
  /** Auto mode: brief confirmation that the speed changed, with the reason. */
  applied(host: HTMLElement, decision: Decision, ctx: VideoContext): void;
  hide(): void;
}

export interface ControllerDeps {
  findSurface(): Surface;
  now(): number;
  /** navigator.languages; with settings.extraLanguages, the languages the user understands. */
  browserLanguages(): readonly string[];
  ui: ControllerUi;
  onContext(ctx: VideoContext, decision: Decision): void;
  onSaved(seconds: number): void;
  /** The user settled on a speed by hand (after MANUAL_SETTLE_MS without changes, or on leaving the video). */
  onManual(change: ManualChange): void;
}

export interface ManualChange {
  videoId: string;
  channelId: string;
  channelName: string;
  speed: number;
}

/** Rate changes within this window after we set a rate, or after an ad, are not the user's. */
export const IGNORE_RATECHANGE_MS = 1500;
export const FLUSH_SAVED_MS = 15_000;
/** Wait this long after the last manual change before reporting it (the user may press ">" several times). */
export const MANUAL_SETTLE_MS = 3000;
const EPSILON = 0.01;

interface Current {
  videoId: string;
  ctx: VideoContext;
  decision: Decision;
  /** Rate we keep enforcing for this video. null = nothing chosen (suggest mode, not picked yet). */
  chosenRate: number | null;
  userOverrode: boolean;
}

function isAdShowing(player: HTMLElement): boolean {
  return player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting');
}

/**
 * Id of the video in the player. If YouTube removed or renamed its player
 * API, fall back to the page address so the default speed keeps working.
 */
export function currentVideoId(surface: Surface): string | null {
  const player = surface.player;
  if (!player) return null;
  if (typeof player.getVideoData !== 'function') return surface.urlVideoId;
  return player.getVideoData()?.video_id ?? null;
}

/**
 * Id of the audio track the player plays now, or null if the player can't tell.
 * getAudioTrack() returns a minified object whose field names change between
 * player builds, so look for a known track id in it, or one level down.
 */
function selectedAudioTrackId(player: PlayerApi, known: ReadonlySet<string>): string | null {
  const track = player.getAudioTrack?.();
  if (!track || typeof track !== 'object') return null;
  for (const value of [track, ...Object.values(track)]) {
    const id = (value as { id?: unknown } | null)?.id;
    if (typeof id === 'string' && known.has(id)) return id;
  }
  return null;
}

/**
 * Language of the speech the viewer hears ("hi"), or null when unknown.
 *
 * A video with several audio tracks lists them in streamingData. YouTube can
 * play an auto-dub (e.g. English for an English viewer) instead of the
 * original, and the viewer can switch tracks. So follow the track playing
 * now; if the player can't tell, the track YouTube starts with.
 * Otherwise the auto-captions ("asr") tell: they are generated from the speech.
 */
export function spokenLanguage(response: PlayerResponse | undefined, player: PlayerApi): string | null {
  const trackIds = new Set<string>();
  let defaultId: string | undefined;
  for (const format of response?.streamingData?.adaptiveFormats ?? []) {
    const id = format.audioTrack?.id;
    if (typeof id !== 'string') continue;
    trackIds.add(id);
    if (format.audioTrack?.audioIsDefault) defaultId ??= id;
  }
  if (trackIds.size > 0) {
    const id = selectedAudioTrackId(player, trackIds) ?? defaultId;
    const language = primaryLanguage(id?.split('.')[0]);
    if (language) return language;
  }
  const asr = response?.captions?.playerCaptionsTracklistRenderer?.captionTracks?.find((t) => t.kind === 'asr');
  return primaryLanguage(asr?.languageCode);
}

/**
 * Builds the video context from the player. Returns null while YouTube is
 * still loading the new video (the player response can lag behind the
 * video id during in-page navigation); the caller retries on the next tick.
 */
export function buildContext(surface: Surface): VideoContext | null {
  const player = surface.player;
  const data = player?.getVideoData?.();
  const videoId = currentVideoId(surface);
  if (!player || !videoId) return null;

  let response: PlayerResponse | undefined;
  if (typeof player.getPlayerResponse === 'function') {
    response = player.getPlayerResponse();
    const responseId = response?.videoDetails?.videoId;
    if (!responseId || responseId !== videoId) return null;
  }
  const details = response?.videoDetails;
  const channelName = details?.author ?? data?.author ?? null;
  const category = response?.microformat?.playerMicroformatRenderer?.category ?? null;
  const isLive = Boolean(data?.isLive || details?.isLive);
  const length = Number(details?.lengthSeconds);
  const mediaDuration = surface.video?.duration;
  const durationSec =
    isLive ? null : length > 0 ? length : mediaDuration && Number.isFinite(mediaDuration) ? mediaDuration : null;
  return {
    videoId,
    channelId: details?.channelId ?? null,
    channelName,
    category,
    isMusic: isMusicVideo(category, channelName),
    durationSec,
    language: spokenLanguage(response, player),
    isShort: surface.isShort,
    isLive,
  };
}

export function createController(deps: ControllerDeps) {
  let settings: Settings | null = null;
  let current: Current | null = null;
  let lastStartedVideoId: string | null = null;
  let boundVideo: HTMLVideoElement | null = null;
  let ignoreRateChangeUntil = 0;
  let progress: { videoId: string; time: number; at: number } | null = null;
  let pendingSaved = 0;
  let lastFlush = deps.now();
  let pendingManual: (ManualChange & { at: number }) | null = null;

  function noteManual(speed: number): void {
    if (!current) return;
    const { ctx, decision } = current;
    // Live speed is fixed; without a channel there is nothing to remember;
    // picking the speed the rules already chose teaches nothing.
    if (!ctx.channelId || ctx.isLive || Math.abs(speed - decision.speed) <= EPSILON) {
      pendingManual = null;
      return;
    }
    pendingManual = {
      videoId: ctx.videoId,
      channelId: ctx.channelId,
      channelName: ctx.channelName ?? ctx.channelId,
      speed,
      at: deps.now(),
    };
  }

  function flushManual(force: boolean): void {
    if (!pendingManual || (!force && deps.now() - pendingManual.at < MANUAL_SETTLE_MS)) return;
    const { at: _at, ...change } = pendingManual;
    pendingManual = null;
    deps.onManual(change);
  }

  function apply(surface: Surface, rate: number): void {
    const { player, video } = surface;
    if (!player || !video) return;
    ignoreRateChangeUntil = deps.now() + IGNORE_RATECHANGE_MS;
    // Player API first, so YouTube's own speed menu stays in sync.
    player.setPlaybackRate?.(rate);
    // YouTube's API caps at 2x; the media element accepts more.
    if (Math.abs(video.playbackRate - rate) > EPSILON) video.playbackRate = rate;
  }

  function onRateChange(): void {
    if (!current || deps.now() < ignoreRateChangeUntil) return;
    const surface = deps.findSurface();
    if (!surface.player || !surface.video || isAdShowing(surface.player)) return;
    if (currentVideoId(surface) !== current.videoId) return;
    const rate = surface.video.playbackRate;
    const target = current.chosenRate;
    const matchesTarget = target !== null && Math.abs(rate - target) <= EPSILON;
    if (matchesTarget && !current.userOverrode) return; // our own rate, nothing new
    // The user picked a speed (YouTube menu, Shift+< / Shift+>). Respect it for this video.
    // Going back to our rate ends the override and clears the pending manual change.
    current.userOverrode = !matchesTarget;
    if (!matchesTarget) deps.ui.hide();
    noteManual(rate);
  }

  function bindVideo(video: HTMLVideoElement | null): void {
    if (video === boundVideo) return;
    boundVideo?.removeEventListener('ratechange', onRateChange);
    boundVideo?.removeEventListener('loadedmetadata', evaluate);
    boundVideo?.removeEventListener('playing', evaluate);
    boundVideo = video;
    video?.addEventListener('ratechange', onRateChange);
    video?.addEventListener('loadedmetadata', evaluate);
    video?.addEventListener('playing', evaluate);
  }

  function startVideo(surface: Surface, player: PlayerElement, s: Settings): void {
    const ctx = buildContext(surface);
    if (!ctx) return; // not ready yet
    const decision = resolveSpeed(ctx, s, userLanguages(deps.browserLanguages(), s.extraLanguages));
    flushManual(true); // a change on the previous video still counts
    // Settings changes re-run the rules for the same video; keep its toast (e.g. "Saved…").
    if (lastStartedVideoId !== ctx.videoId) deps.ui.hide();
    lastStartedVideoId = ctx.videoId;
    current = { videoId: ctx.videoId, ctx, decision, chosenRate: null, userOverrode: false };
    deps.onContext(ctx, decision);

    if (s.mode === 'auto') {
      current.chosenRate = decision.speed;
      const changed = Math.abs((surface.video?.playbackRate ?? 1) - decision.speed) > EPSILON;
      apply(surface, decision.speed);
      // The language cap always explains itself: it offers the one-click "I understand" fix,
      // even when YouTube had already restored the same speed.
      if (changed || decision.reason === 'language') deps.ui.applied(player, decision, ctx);
    } else if (s.mode === 'suggest') {
      const videoId = ctx.videoId;
      deps.ui.suggest(player, decision, (speed) => {
        if (!current || current.videoId !== videoId) return;
        current.chosenRate = speed;
        current.userOverrode = false;
        apply(deps.findSurface(), speed);
      });
    }
  }

  function evaluate(): void {
    const surface = deps.findSurface();
    bindVideo(surface.video);
    const { player, video } = surface;
    if (!settings || !player || !video) return;

    if (isAdShowing(player)) {
      // Ads stay at YouTube's speed. When the ad ends YouTube may reset the
      // rate; that reset must not count as a user change.
      ignoreRateChangeUntil = deps.now() + IGNORE_RATECHANGE_MS;
      return;
    }

    const videoId = currentVideoId(surface);
    if (!videoId) return;
    if (!current || current.videoId !== videoId) {
      startVideo(surface, player, settings);
      return;
    }
    // Same video, other audio track (e.g. the original instead of YouTube's auto-dub):
    // a new spoken language, so run the rules again, as for new settings.
    const ctx = buildContext(surface);
    if (ctx && ctx.language !== current.ctx.language) {
      startVideo(surface, player, settings);
      return;
    }
    // Same video: re-assert our rate if YouTube reset it (e.g. after an ad).
    if (
      current.chosenRate !== null &&
      !current.userOverrode &&
      Math.abs(video.playbackRate - current.chosenRate) > EPSILON
    ) {
      apply(surface, current.chosenRate);
    }
  }

  function trackProgress(): void {
    const surface = deps.findSurface();
    const { player, video } = surface;
    const at = deps.now();
    const videoId = currentVideoId(surface);
    if (!player || !video || !videoId || video.paused || video.ended || isAdShowing(player)) {
      progress = null;
    } else {
      if (progress && progress.videoId === videoId) {
        pendingSaved += savedFromProgress(video.currentTime - progress.time, (at - progress.at) / 1000, video.playbackRate);
      }
      progress = { videoId, time: video.currentTime, at };
    }
    if (at - lastFlush >= FLUSH_SAVED_MS) flush();
  }

  function flush(): void {
    lastFlush = deps.now();
    if (pendingSaved > 0) {
      deps.onSaved(pendingSaved);
      pendingSaved = 0;
    }
  }

  return {
    setSettings(next: Settings): void {
      settings = next;
      // New settings (e.g. a channel override from the popup) re-run the rules for the open video.
      current = null;
      evaluate();
    },
    /** Called on navigation events and on a 1 s interval. */
    tick(): void {
      evaluate();
      trackProgress();
      flushManual(false);
    },
    /** The user picked a speed through Pace (player pill or popup). Kept for this video, also after ads. */
    userSetRate(rate: number): void {
      const surface = deps.findSurface();
      if (!current || !surface.player || isAdShowing(surface.player)) return;
      current.chosenRate = rate;
      current.userOverrode = false;
      deps.ui.hide();
      apply(surface, rate);
      noteManual(rate);
    },
    evaluate,
    flush,
  };
}

export type Controller = ReturnType<typeof createController>;
