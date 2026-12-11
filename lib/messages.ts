import type { ManualChange } from './controller';
import type { Decision, VideoContext } from './rules';
import type { Settings } from './settings';
import type { CaptionTrack } from './subtitles/captions';

/**
 * The page script (MAIN world) and the content script (isolated world) talk
 * through window.postMessage. The page itself can post these too, so the
 * receiver validates every payload. Nothing here is security-sensitive:
 * the worst a spoofed message does is change speed or a saved channel speed
 * on that same page.
 */
export const CHANNEL = 'pace-ext';

export type PageToContent =
  | { type: 'hello' }
  /** captions: YouTube's caption tracks for the video (empty = none). */
  | { type: 'context'; ctx: VideoContext; decision: Decision; captions?: CaptionTrack[] }
  /** Current playback rate, or null when no video is open. Drives the toolbar badge. */
  | { type: 'rate'; rate: number | null }
  | { type: 'saved'; seconds: number }
  | ({ type: 'manual' } & ManualChange)
  | { type: 'remember'; channelId: string; channelName: string; speed: number }
  | { type: 'dismiss-remember'; channelId: string }
  | { type: 'add-language'; language: string };

export type ContentToPage =
  | { type: 'settings'; settings: Settings }
  | { type: 'set-rate'; rate: number }
  | { type: 'offer-remember'; channelId: string; channelName: string; speed: number };

interface Envelope<T> {
  channel: typeof CHANNEL;
  dir: 'to-content' | 'to-page';
  msg: T;
}

export function post(dir: Envelope<unknown>['dir'], msg: PageToContent | ContentToPage): void {
  window.postMessage({ channel: CHANNEL, dir, msg } satisfies Envelope<unknown>, window.location.origin);
}

export function listen<T>(dir: Envelope<unknown>['dir'], handler: (msg: T) => void): () => void {
  const onMessage = (event: MessageEvent) => {
    if (event.source !== window) return;
    const data = event.data as Partial<Envelope<T>> | null;
    if (!data || data.channel !== CHANNEL || data.dir !== dir || !data.msg) return;
    handler(data.msg);
  };
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}

/** Popup → content script (runtime messaging). */
export type PopupRequest = { type: 'get-context' } | { type: 'set-rate'; rate: number };
export type PopupContext = { ctx: VideoContext; decision: Decision; rate: number | null };
export type PopupResponse = PopupContext | null;

/** Content script → background. */
export type BackgroundMessage = { type: 'badge'; rate: number | null } | { type: 'saved'; seconds: number };
