import { describe, expect, it } from 'vitest';
import { recordManual, sanitizeManualLog, shouldOffer } from '@/lib/remember';
import { DEFAULT_SETTINGS, type Settings } from '@/lib/settings';

describe('recordManual', () => {
  it('counts the same speed across different videos', () => {
    let r = recordManual(undefined, 'v1', 1.25);
    expect(r).toEqual({ speed: 1.25, count: 1, lastVideoId: 'v1' });
    r = recordManual(r, 'v2', 1.25);
    expect(r.count).toBe(2);
  });

  it('restarts the count when the speed differs', () => {
    const r = recordManual(recordManual(undefined, 'v1', 1.25), 'v2', 2);
    expect(r).toEqual({ speed: 2, count: 1, lastVideoId: 'v2' });
  });

  it('does not count the same video twice', () => {
    const r = recordManual(recordManual(undefined, 'v1', 1.25), 'v1', 1.25);
    expect(r.count).toBe(1);
  });

  it('lets a later pick on the same video replace that vote', () => {
    // First vote on v1 changes from 1.25 to 2: still one vote, now for 2.
    expect(recordManual(recordManual(undefined, 'v1', 1.25), 'v1', 2)).toEqual({ speed: 2, count: 1, lastVideoId: 'v1' });
    // Two votes for 1.25, then the user changes to 2 on v2: start over at 2.
    const two = recordManual(recordManual(undefined, 'v1', 1.25), 'v2', 1.25);
    expect(recordManual(two, 'v2', 2)).toEqual({ speed: 2, count: 1, lastVideoId: 'v2' });
  });
});

describe('shouldOffer', () => {
  const settings: Settings = { ...DEFAULT_SETTINGS };
  const twice = { speed: 1.25, count: 2, lastVideoId: 'v2' };

  it('offers after two videos', () => {
    expect(shouldOffer(twice, 'UC1', settings)).toBe(true);
    expect(shouldOffer({ ...twice, count: 1 }, 'UC1', settings)).toBe(false);
  });

  it('never offers again for a dismissed channel', () => {
    expect(shouldOffer(twice, 'UC1', { ...settings, rememberDismissed: ['UC1'] })).toBe(false);
  });

  it('does not offer the speed the channel already has, but offers a new one', () => {
    const withOverride = { ...settings, channelOverrides: { UC1: { name: 'A', speed: 1.25 } } };
    expect(shouldOffer(twice, 'UC1', withOverride)).toBe(false);
    expect(shouldOffer({ ...twice, speed: 2 }, 'UC1', withOverride)).toBe(true);
  });
});

describe('sanitizeManualLog', () => {
  it('keeps well-formed records only', () => {
    expect(
      sanitizeManualLog({ UC1: { speed: 1.5, count: 2, lastVideoId: 'v' }, UC2: { speed: '1' }, UC3: null }),
    ).toEqual({ UC1: { speed: 1.5, count: 2, lastVideoId: 'v' } });
    expect(sanitizeManualLog('x')).toEqual({});
  });
});
