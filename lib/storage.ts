import { browser } from 'wxt/browser';
import { sanitizeManualLog, type ManualLog } from './remember';
import { sanitizeSettings, type Settings } from './settings';
import { addSaved, sanitizeStats, type Stats } from './stats';

// Settings live in sync storage (follow the user across devices).
// Stats live in local storage (written often; sync has strict write quotas).

export async function loadSettings(): Promise<Settings> {
  const { settings } = await browser.storage.sync.get('settings');
  return sanitizeSettings(settings);
}

export async function saveSettings(settings: Settings): Promise<void> {
  await browser.storage.sync.set({ settings: sanitizeSettings(settings) });
}

let settingsWrite: Promise<unknown> = Promise.resolve();

/** Read-modify-write, serialized per context. */
export function updateSettings(change: (s: Settings) => Settings): Promise<unknown> {
  settingsWrite = settingsWrite.then(async () => saveSettings(change(await loadSettings()))).catch(() => undefined);
  return settingsWrite;
}

export function watchSettings(onChange: (settings: Settings) => void): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area === 'sync' && changes.settings) onChange(sanitizeSettings(changes.settings.newValue));
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

export async function loadStats(): Promise<Stats> {
  const { stats } = await browser.storage.local.get('stats');
  return sanitizeStats(stats);
}

let statsWrite: Promise<unknown> = Promise.resolve();

/** Serialized; called only from the background so all tabs share one writer. */
export function recordSaved(seconds: number): Promise<unknown> {
  statsWrite = statsWrite
    .then(async () => {
      const stats = await loadStats();
      await browser.storage.local.set({ stats: addSaved(stats, seconds, new Date()) });
    })
    .catch(() => undefined);
  return statsWrite;
}

export async function loadManualLog(): Promise<ManualLog> {
  const { manualLog } = await browser.storage.local.get('manualLog');
  return sanitizeManualLog(manualLog);
}

export async function saveManualLog(log: ManualLog): Promise<void> {
  await browser.storage.local.set({ manualLog: log });
}
