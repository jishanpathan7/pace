import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  loadSubtitlesEnabled,
  saveSubtitlesEnabled,
  shouldGenerateSubtitles,
  watchSubtitlesEnabled,
} from '@/lib/subtitles/enabled';
import type { CaptionTrack } from '@/lib/subtitles/captions';

const track: CaptionTrack = { languageCode: 'en', kind: 'manual' };

describe('subtitles switch', () => {
  beforeEach(() => fakeBrowser.reset());

  it('is off until the user turns it on', async () => {
    expect(await loadSubtitlesEnabled()).toBe(false);
  });

  it('ignores stored values that are not exactly true', async () => {
    await fakeBrowser.storage.local.set({ subtitlesEnabled: 'yes' });
    expect(await loadSubtitlesEnabled()).toBe(false);
  });

  it('saves the choice on this device only (local storage)', async () => {
    await saveSubtitlesEnabled(true);
    expect(await loadSubtitlesEnabled()).toBe(true);
    expect(await fakeBrowser.storage.sync.get('subtitlesEnabled')).toEqual({});
  });

  it('tells listeners when it changes, and stops when asked', async () => {
    const seen: boolean[] = [];
    const stop = watchSubtitlesEnabled((on) => seen.push(on));
    await saveSubtitlesEnabled(true);
    await saveSubtitlesEnabled(false);
    stop();
    await saveSubtitlesEnabled(true);
    expect(seen).toEqual([true, false]);
  });

  it('ignores other settings', async () => {
    const seen: boolean[] = [];
    watchSubtitlesEnabled((on) => seen.push(on));
    await fakeBrowser.storage.local.set({ subtitleStyle: { look: 'classic' } });
    expect(seen).toEqual([]);
  });
});

describe('when to generate subtitles', () => {
  it('never while the switch is off, even for videos without captions or when forced', () => {
    expect(shouldGenerateSubtitles(false, false, [])).toBe(false);
    expect(shouldGenerateSubtitles(false, true, [track])).toBe(false);
  });

  it('when on, only for videos without captions', () => {
    expect(shouldGenerateSubtitles(true, false, [])).toBe(true);
    expect(shouldGenerateSubtitles(true, false, [track])).toBe(false);
  });

  it('waits while the caption info is not known yet', () => {
    expect(shouldGenerateSubtitles(true, false, null)).toBe(false);
  });

  it('when on and forced (testing), also for videos with captions', () => {
    expect(shouldGenerateSubtitles(true, true, [track])).toBe(true);
    expect(shouldGenerateSubtitles(true, true, null)).toBe(true);
  });
});
