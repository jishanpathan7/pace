import { describe, expect, it } from 'vitest';
import { isMusicVideo, resolveSpeed, type VideoContext } from '@/lib/rules';
import { DEFAULT_SETTINGS, type Settings } from '@/lib/settings';

const base: VideoContext = {
  videoId: 'v1',
  channelId: 'UC1',
  channelName: 'Chan',
  category: 'Education',
  isMusic: false,
  durationSec: 1200,
  language: 'en',
  isShort: false,
  isLive: false,
};
const settings: Settings = { ...DEFAULT_SETTINGS, defaultSpeed: 1.75 };
const en = new Set(['en']);

describe('resolveSpeed', () => {
  it('uses the default speed for a normal video', () => {
    expect(resolveSpeed(base, settings, en)).toEqual({ speed: 1.75, reason: 'default' });
  });

  it('plays music at 1x when enabled, default when disabled', () => {
    const music = { ...base, isMusic: true };
    expect(resolveSpeed(music, settings, en)).toEqual({ speed: 1, reason: 'music' });
    expect(resolveSpeed(music, { ...settings, musicAt1x: false }, en).speed).toBe(1.75);
  });

  it('plays Shorts at 1x when enabled, default when disabled', () => {
    const short = { ...base, isShort: true };
    expect(resolveSpeed(short, settings, en)).toEqual({ speed: 1, reason: 'shorts' });
    expect(resolveSpeed(short, { ...settings, shortsAt1x: false }, en).speed).toBe(1.75);
  });

  it('always plays live streams at 1x', () => {
    expect(resolveSpeed({ ...base, isLive: true }, settings, en)).toEqual({ speed: 1, reason: 'live' });
  });

  it('lets a channel override win over every other rule', () => {
    const s = { ...settings, channelOverrides: { UC1: { name: 'Chan', speed: 2 } } };
    expect(resolveSpeed({ ...base, isMusic: true, isShort: true, durationSec: 30, language: 'hi' }, s, en)).toEqual({
      speed: 2,
      reason: 'channel',
    });
    expect(resolveSpeed({ ...base, isLive: true }, s, en).reason).toBe('channel');
  });

  it('ignores overrides when the channel id is unknown', () => {
    const s = { ...settings, channelOverrides: { UC1: { name: 'Chan', speed: 2 } } };
    expect(resolveSpeed({ ...base, channelId: null }, s, en).reason).toBe('default');
  });

  describe('short clips', () => {
    it('plays videos under the limit at 1x', () => {
      expect(resolveSpeed({ ...base, durationSec: 179 }, settings, en)).toEqual({ speed: 1, reason: 'short-clip' });
      expect(resolveSpeed({ ...base, durationSec: 180 }, settings, en).reason).toBe('default');
    });

    it('is off at 0 and skipped when the length is unknown', () => {
      expect(resolveSpeed({ ...base, durationSec: 30 }, { ...settings, shortClipMinutes: 0 }, en).reason).toBe('default');
      expect(resolveSpeed({ ...base, durationSec: null }, settings, en).reason).toBe('default');
    });

    it('does not apply to Shorts (they follow their own switch)', () => {
      const short = { ...base, isShort: true, durationSec: 40 };
      expect(resolveSpeed(short, { ...settings, shortsAt1x: false }, en)).toEqual({ speed: 1.75, reason: 'default' });
    });

    it('beats category speeds', () => {
      const s = { ...settings, categorySpeeds: { Education: 2 } };
      expect(resolveSpeed({ ...base, durationSec: 60 }, s, en).reason).toBe('short-clip');
    });
  });

  describe('category speeds', () => {
    it('uses the category speed instead of the default', () => {
      const s = { ...settings, categorySpeeds: { Education: 2, Gaming: 1.25 } };
      expect(resolveSpeed(base, s, en)).toEqual({ speed: 2, reason: 'category' });
      expect(resolveSpeed({ ...base, category: 'Gaming' }, s, en)).toEqual({ speed: 1.25, reason: 'category' });
      expect(resolveSpeed({ ...base, category: 'Comedy' }, s, en).reason).toBe('default');
    });
  });

  describe('other languages', () => {
    it('caps the speed for a language you do not list', () => {
      expect(resolveSpeed({ ...base, language: 'hi' }, settings, en)).toEqual({ speed: 1.25, reason: 'language' });
    });

    it('does not cap languages you understand, unknown languages, or when off', () => {
      expect(resolveSpeed({ ...base, language: 'hi' }, settings, new Set(['en', 'hi'])).reason).toBe('default');
      expect(resolveSpeed({ ...base, language: null }, settings, en).reason).toBe('default');
      expect(resolveSpeed({ ...base, language: 'hi' }, { ...settings, otherLanguageSpeed: null }, en).reason).toBe(
        'default',
      );
    });

    it('only lowers the speed, never raises it', () => {
      const s = { ...settings, categorySpeeds: { Education: 1.25 }, otherLanguageSpeed: 1.5 };
      expect(resolveSpeed({ ...base, language: 'hi' }, s, en)).toEqual({ speed: 1.25, reason: 'category' });
    });

    it('caps category speeds too', () => {
      const s = { ...settings, categorySpeeds: { Education: 2.5 } };
      expect(resolveSpeed({ ...base, language: 'es' }, s, en)).toEqual({ speed: 1.25, reason: 'language' });
    });
  });
});

describe('isMusicVideo', () => {
  it('detects the Music category and auto-generated Topic channels', () => {
    expect(isMusicVideo('Music', 'Rick Astley')).toBe(true);
    expect(isMusicVideo('Entertainment', 'Rick Astley - Topic')).toBe(true);
    expect(isMusicVideo('Education', '3Blue1Brown')).toBe(false);
    expect(isMusicVideo(null, null)).toBe(false);
    expect(isMusicVideo('Education', 'Topic Talks')).toBe(false);
  });
});
