import { describe, expect, it } from 'vitest';
import {
  badgeText,
  DEFAULT_SETTINGS,
  formatSpeed,
  isValidSpeed,
  nextPreset,
  nudgeSpeed,
  sanitizeSettings,
} from '@/lib/settings';

describe('sanitizeSettings', () => {
  it('returns defaults for empty or garbage input', () => {
    expect(sanitizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings('nope')).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps valid fields and replaces invalid ones', () => {
    const s = sanitizeSettings({ mode: 'suggest', defaultSpeed: 99, musicAt1x: false, shortsAt1x: 'yes' });
    expect(s.mode).toBe('suggest');
    expect(s.defaultSpeed).toBe(DEFAULT_SETTINGS.defaultSpeed);
    expect(s.musicAt1x).toBe(false);
    expect(s.shortsAt1x).toBe(DEFAULT_SETTINGS.shortsAt1x);
  });

  it('keeps player toggles and dedupes dismissed channels', () => {
    const s = sanitizeSettings({ showPill: false, showRemaining: 'no', rememberDismissed: ['UC1', 'UC1', 7, '', 'UC2'] });
    expect(s.showPill).toBe(false);
    expect(s.showRemaining).toBe(true);
    expect(s.rememberDismissed).toEqual(['UC1', 'UC2']);
  });

  it('validates the new rule settings', () => {
    const s = sanitizeSettings({
      shortClipMinutes: 4,
      categorySpeeds: { Education: 2, Music: 2, Nope: 1.5, Gaming: 9 },
      otherLanguageSpeed: null,
      extraLanguages: ['hi', 'hi', 'EN', 'es', 3],
    });
    expect(s.shortClipMinutes).toBe(DEFAULT_SETTINGS.shortClipMinutes);
    expect(s.categorySpeeds).toEqual({ Education: 2 });
    expect(s.otherLanguageSpeed).toBeNull();
    expect(s.extraLanguages).toEqual(['hi', 'es']);
    expect(sanitizeSettings({ otherLanguageSpeed: 'x' }).otherLanguageSpeed).toBe(1.25);
    expect(sanitizeSettings({ shortClipMinutes: 0 }).shortClipMinutes).toBe(0);
  });

  it('rejects unknown modes', () => {
    expect(sanitizeSettings({ mode: 'turbo' }).mode).toBe('auto');
  });

  it('drops channel overrides with invalid speeds and fills missing names', () => {
    const s = sanitizeSettings({
      channelOverrides: {
        UCgood: { name: 'Good', speed: 2 },
        UCnoName: { speed: 1.25 },
        UCbad: { name: 'Bad', speed: 10 },
        UCnull: null,
      },
    });
    expect(s.channelOverrides).toEqual({
      UCgood: { name: 'Good', speed: 2 },
      UCnoName: { name: 'UCnoName', speed: 1.25 },
    });
  });
});

describe('isValidSpeed', () => {
  it('accepts 0.25..3 only', () => {
    expect(isValidSpeed(0.25)).toBe(true);
    expect(isValidSpeed(3)).toBe(true);
    expect(isValidSpeed(0.2)).toBe(false);
    expect(isValidSpeed(3.01)).toBe(false);
    expect(isValidSpeed(Number.NaN)).toBe(false);
    expect(isValidSpeed('1.5')).toBe(false);
  });
});

describe('formatSpeed', () => {
  it('trims trailing zeros', () => {
    expect(formatSpeed(1)).toBe('1×');
    expect(formatSpeed(1.5)).toBe('1.5×');
    expect(formatSpeed(1.25)).toBe('1.25×');
  });
});

describe('speed helpers', () => {
  it('nextPreset steps up and wraps to 1x', () => {
    expect(nextPreset(1)).toBe(1.25);
    expect(nextPreset(1.5)).toBe(1.75);
    expect(nextPreset(1.6)).toBe(1.75);
    expect(nextPreset(3)).toBe(1);
  });

  it('nudgeSpeed rounds to 0.05 and clamps', () => {
    expect(nudgeSpeed(1.5, 0.05)).toBe(1.55);
    expect(nudgeSpeed(1.55, -0.05)).toBe(1.5);
    expect(nudgeSpeed(1.57, 0.05)).toBe(1.6);
    expect(nudgeSpeed(2.98, 0.05)).toBe(3);
    expect(nudgeSpeed(0.27, -0.05)).toBe(0.25);
  });

  it('badgeText is empty at 1x and short otherwise', () => {
    expect(badgeText(null)).toBe('');
    expect(badgeText(1)).toBe('');
    expect(badgeText(1.5)).toBe('1.5');
    expect(badgeText(2)).toBe('2');
    expect(badgeText(1.25)).toBe('1.25');
    expect(badgeText(1.55000001)).toBe('1.55');
  });
});
