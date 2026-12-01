export interface Stats {
  /** Seconds saved, keyed by local day "YYYY-MM-DD". */
  savedByDay: Record<string, number>;
}

export const EMPTY_STATS: Stats = { savedByDay: {} };

const SITCOM_SECONDS = 22 * 60;
const MOVIE_SECONDS = 2 * 3600;

/**
 * Seconds saved while the video advanced `contentDelta` seconds in `realDelta`
 * wall-clock seconds at `rate`. 60 s of video at 1.5x takes 40 s: 20 s saved.
 * Uses video progress, not timers, because browsers throttle timers in
 * background tabs. A jump bigger than playback can explain is a seek: no credit.
 * Rates at or below 1x save nothing.
 */
export function savedFromProgress(contentDelta: number, realDelta: number, rate: number): number {
  if (!(rate > 1) || !(contentDelta > 0) || !(realDelta > 0)) return 0;
  if (contentDelta > realDelta * rate * 1.25 + 0.5) return 0;
  return contentDelta * (1 - 1 / rate);
}

const pad = (n: number) => String(n).padStart(2, '0');

export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function monthKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

const valid = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

export function sanitizeStats(raw: unknown): Stats {
  const out: Stats = { savedByDay: {} };
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const days = r.savedByDay;
  if (days && typeof days === 'object') {
    for (const [k, v] of Object.entries(days)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && valid(v)) out.savedByDay[k] = v;
    }
  }
  // v0.1 stored months. Keep those totals on the 1st of their month.
  const months = r.savedByMonth;
  if (months && typeof months === 'object') {
    for (const [k, v] of Object.entries(months)) {
      if (/^\d{4}-\d{2}$/.test(k) && valid(v)) {
        const key = `${k}-01`;
        out.savedByDay[key] = (out.savedByDay[key] ?? 0) + v;
      }
    }
  }
  return out;
}

export function addSaved(stats: Stats, seconds: number, now: Date): Stats {
  if (!(seconds > 0)) return stats;
  const key = dayKey(now);
  return { savedByDay: { ...stats.savedByDay, [key]: (stats.savedByDay[key] ?? 0) + seconds } };
}

export function totalSaved(stats: Stats): number {
  return Object.values(stats.savedByDay).reduce((a, b) => a + b, 0);
}

export function savedInMonth(stats: Stats, now: Date): number {
  const prefix = `${monthKey(now)}-`;
  return Object.entries(stats.savedByDay)
    .filter(([k]) => k.startsWith(prefix))
    .reduce((sum, [, v]) => sum + v, 0);
}

/** The last 7 days, oldest first, ending today. */
export function lastSevenDays(stats: Stats, now: Date): { date: Date; seconds: number }[] {
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - i));
    return { date, seconds: stats.savedByDay[dayKey(date)] ?? 0 };
  });
}

/** A friendly comparison for a saved duration, or null when it is too small to compare. */
export function equivalence(seconds: number): string | null {
  if (seconds >= MOVIE_SECONDS) {
    const n = Math.round(seconds / MOVIE_SECONDS);
    return `That's about ${n} ${n === 1 ? 'movie' : 'movies'}`;
  }
  if (seconds >= SITCOM_SECONDS) {
    const n = Math.round(seconds / SITCOM_SECONDS);
    return `That's about ${n} TV ${n === 1 ? 'episode' : 'episodes'}`;
  }
  return null;
}

export function formatDuration(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}
