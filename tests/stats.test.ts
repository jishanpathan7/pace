import { describe, expect, it } from 'vitest';
import {
  addSaved,
  dayKey,
  EMPTY_STATS,
  equivalence,
  formatDuration,
  lastSevenDays,
  monthKey,
  sanitizeStats,
  savedFromProgress,
  savedInMonth,
  totalSaved,
} from '@/lib/stats';

describe('savedFromProgress', () => {
  it('credits the difference between video time and wall time', () => {
    // 60 s of video at 1.5x takes 40 s of real time: 20 s saved.
    expect(savedFromProgress(60, 40, 1.5)).toBeCloseTo(20);
    expect(savedFromProgress(2, 1, 2)).toBeCloseTo(1);
  });

  it('gives nothing at or below 1x', () => {
    expect(savedFromProgress(10, 10, 1)).toBe(0);
    expect(savedFromProgress(5, 10, 0.5)).toBe(0);
  });

  it('gives nothing for seeks (jumps playback cannot explain) or backwards moves', () => {
    expect(savedFromProgress(120, 1, 1.5)).toBe(0);
    expect(savedFromProgress(-30, 1, 1.5)).toBe(0);
    expect(savedFromProgress(1, 0, 1.5)).toBe(0);
  });

  it('works when timers were throttled (long real gap, matching progress)', () => {
    // Background tab: one tick after 60 s, video moved 90 s at 1.5x.
    expect(savedFromProgress(90, 60, 1.5)).toBeCloseTo(30);
  });
});

describe('stats storage helpers', () => {
  const dec15 = new Date(2026, 11, 15);
  const dec31 = new Date(2026, 11, 31);
  const jan2 = new Date(2027, 0, 2);

  it('keys by local day and month', () => {
    expect(dayKey(dec15)).toBe('2026-12-15');
    expect(dayKey(jan2)).toBe('2027-01-02');
    expect(monthKey(jan2)).toBe('2027-01');
  });

  it('adds to the current day and totals across days', () => {
    let s = addSaved(EMPTY_STATS, 30, dec15);
    s = addSaved(s, 15, dec15);
    s = addSaved(s, 10, jan2);
    expect(s.savedByDay).toEqual({ '2026-12-15': 45, '2027-01-02': 10 });
    expect(totalSaved(s)).toBe(55);
  });

  it('sums a month', () => {
    let s = addSaved(EMPTY_STATS, 30, dec15);
    s = addSaved(s, 20, dec31);
    s = addSaved(s, 10, jan2);
    expect(savedInMonth(s, dec15)).toBe(50);
    expect(savedInMonth(s, jan2)).toBe(10);
  });

  it('returns the last 7 days ending today, across a month boundary', () => {
    const s = addSaved(addSaved(EMPTY_STATS, 60, dec31), 30, jan2);
    const week = lastSevenDays(s, jan2);
    expect(week).toHaveLength(7);
    expect(dayKey(week[0]!.date)).toBe('2026-12-27');
    expect(dayKey(week[6]!.date)).toBe('2027-01-02');
    expect(week.map((d) => d.seconds)).toEqual([0, 0, 0, 0, 60, 0, 30]);
  });

  it('ignores zero or negative additions without copying', () => {
    expect(addSaved(EMPTY_STATS, 0, dec15)).toBe(EMPTY_STATS);
    expect(addSaved(EMPTY_STATS, -5, dec15)).toBe(EMPTY_STATS);
  });

  it('sanitizes stored stats', () => {
    expect(sanitizeStats(undefined)).toEqual({ savedByDay: {} });
    expect(sanitizeStats({ savedByDay: { '2026-12-01': 10, bad: 5, '2026-11-02': -1, '2026-10-03': 'x' } })).toEqual({
      savedByDay: { '2026-12-01': 10 },
    });
  });

  it('migrates v0.1 monthly totals to the 1st of the month', () => {
    expect(sanitizeStats({ savedByMonth: { '2026-11': 120 }, savedByDay: { '2026-11-01': 5 } })).toEqual({
      savedByDay: { '2026-11-01': 125 },
    });
  });
});

describe('equivalence', () => {
  it('compares to TV episodes and movies', () => {
    expect(equivalence(10 * 60)).toBeNull();
    expect(equivalence(22 * 60)).toBe("That's about 1 TV episode");
    expect(equivalence(66 * 60)).toBe("That's about 3 TV episodes");
    expect(equivalence(2 * 3600)).toBe("That's about 1 movie");
    expect(equivalence(5 * 3600)).toBe("That's about 3 movies");
  });
});

describe('formatDuration', () => {
  it('formats seconds, minutes and hours', () => {
    expect(formatDuration(42.9)).toBe('42s');
    expect(formatDuration(125)).toBe('2m');
    expect(formatDuration(3 * 3600 + 7 * 60 + 5)).toBe('3h 7m');
  });
});
