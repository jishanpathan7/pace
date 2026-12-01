import { describe, expect, it } from 'vitest';
import { clock, remainingLabel } from '@/lib/time';

const now = new Date(2026, 11, 1, 21, 0, 0);
const hhmm = (d: Date) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;

describe('clock', () => {
  it('formats minutes and hours', () => {
    expect(clock(0)).toBe('0:00');
    expect(clock(747)).toBe('12:27');
    expect(clock(3725)).toBe('1:02:05');
    expect(clock(-5)).toBe('0:00');
  });
});

describe('remainingLabel', () => {
  it('shows real time left and the end time at speed', () => {
    // 18:40 video, at 4:00, 1.5x → 14:40 of video → 9:47 real.
    expect(remainingLabel(1120, 240, 1.5, now, hhmm)).toBe('9:47 left · ends 21:09');
  });

  it('shows only the end time at 1x', () => {
    expect(remainingLabel(600, 0, 1, now, hhmm)).toBe('ends 21:10');
  });

  it('returns null for live or unknown durations', () => {
    expect(remainingLabel(Number.POSITIVE_INFINITY, 10, 1.5, now, hhmm)).toBeNull();
    expect(remainingLabel(Number.NaN, 10, 1.5, now, hhmm)).toBeNull();
    expect(remainingLabel(0, 0, 1.5, now, hhmm)).toBeNull();
  });

  it('handles the end of the video', () => {
    expect(remainingLabel(600, 600, 2, now, hhmm)).toBe('0:00 left · ends 21:00');
  });
});
