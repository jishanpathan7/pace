import { browser } from 'wxt/browser';
import { needsGeneratedSubtitles, type CaptionTrack } from './captions';

/**
 * The user's switch for generated subtitles. Off by default: turning it on
 * downloads the speech model (about 200 MB) on first use, so it is the
 * user's choice. Stored per device (local storage), because each device
 * downloads and runs its own model.
 */

const KEY = 'subtitlesEnabled';

export async function loadSubtitlesEnabled(): Promise<boolean> {
  const stored = await browser.storage.local.get(KEY);
  return stored[KEY] === true;
}

export async function saveSubtitlesEnabled(on: boolean): Promise<void> {
  await browser.storage.local.set({ [KEY]: on });
}

export function watchSubtitlesEnabled(onChange: (on: boolean) => void): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area === 'local' && changes[KEY]) onChange(changes[KEY].newValue === true);
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

/**
 * Whether to generate subtitles for the open video: only when the user turned
 * them on, and only for videos without captions (`force` also covers videos
 * with captions, for testing). `tracks` null = caption info not known yet.
 */
export function shouldGenerateSubtitles(enabled: boolean, force: boolean, tracks: readonly CaptionTrack[] | null): boolean {
  if (!enabled) return false;
  return force || (tracks !== null && needsGeneratedSubtitles(tracks));
}
