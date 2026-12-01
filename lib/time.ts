/** "1:02:05" or "12:27". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

const defaultTimeFormat = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/**
 * Text for the player bar: real time left at this speed and when the video ends.
 * At 1x YouTube's own time already says how long is left, so only the end time shows.
 * Returns null when there is nothing sensible to show (live, unknown duration).
 */
export function remainingLabel(
  duration: number,
  current: number,
  rate: number,
  now: Date,
  formatTime: (d: Date) => string = defaultTimeFormat,
): string | null {
  if (!Number.isFinite(duration) || duration <= 0 || !(rate > 0)) return null;
  const realLeft = Math.max(0, duration - current) / rate;
  const ends = formatTime(new Date(now.getTime() + realLeft * 1000));
  return Math.abs(rate - 1) < 0.001 ? `ends ${ends}` : `${clock(realLeft)} left · ends ${ends}`;
}
