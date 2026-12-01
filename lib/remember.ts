import type { Settings } from './settings';

/**
 * "Smart remember": when the user picks the same speed by hand on two
 * different videos of one channel, offer to save it for that channel.
 */
export interface ManualRecord {
  speed: number;
  /** Consecutive different videos where the user settled on `speed`. */
  count: number;
  lastVideoId: string;
}

/** Keyed by channel id. Lives in local storage. */
export type ManualLog = Record<string, ManualRecord>;

export const OFFER_AFTER = 2;
const same = (a: number, b: number) => Math.abs(a - b) < 0.001;

export function recordManual(prev: ManualRecord | undefined, videoId: string, speed: number): ManualRecord {
  if (!prev) return { speed, count: 1, lastVideoId: videoId };
  if (prev.lastVideoId === videoId) {
    // The user changed again on the same video: the latest pick replaces this video's vote.
    if (same(prev.speed, speed)) return prev;
    return prev.count > 1 ? { speed, count: 1, lastVideoId: videoId } : { ...prev, speed };
  }
  return same(prev.speed, speed)
    ? { speed, count: prev.count + 1, lastVideoId: videoId }
    : { speed, count: 1, lastVideoId: videoId };
}

export function shouldOffer(record: ManualRecord, channelId: string, settings: Settings): boolean {
  if (record.count < OFFER_AFTER) return false;
  if (settings.rememberDismissed.includes(channelId)) return false;
  const override = settings.channelOverrides[channelId];
  return !override || !same(override.speed, record.speed);
}

export function sanitizeManualLog(raw: unknown): ManualLog {
  const out: ManualLog = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, v] of Object.entries(raw as Record<string, Partial<ManualRecord>>)) {
    if (v && typeof v.speed === 'number' && typeof v.count === 'number' && typeof v.lastVideoId === 'string') {
      out[id] = { speed: v.speed, count: v.count, lastVideoId: v.lastVideoId };
    }
  }
  return out;
}
