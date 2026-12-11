import { browser } from 'wxt/browser';
import { isSubsRequest, type OffscreenRequest, type SubsProgress, type SubsResponse } from './messages';

/**
 * Background side of generated subtitles: creates the offscreen document
 * that runs the speech model, forwards tab requests to it, and relays model
 * download progress back to the tabs that asked.
 */
export function registerSubtitlesRelay(): void {
  const tabs = new Set<number>();
  let creating: Promise<void> | null = null;

  async function ensureOffscreen(): Promise<void> {
    if (await browser.offscreen.hasDocument()) return;
    creating ??= browser.offscreen
      .createDocument({
        url: 'offscreen.html',
        reasons: ['WORKERS'],
        justification: 'Runs the on-device speech model that generates subtitles for videos without captions.',
      })
      .finally(() => {
        creating = null;
      });
    await creating;
  }

  browser.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (isSubsRequest(message) && sender.tab?.id !== undefined) {
      tabs.add(sender.tab.id);
      ensureOffscreen()
        .then(() => browser.runtime.sendMessage({ ...message, target: 'offscreen' } satisfies OffscreenRequest))
        .then((res: SubsResponse) => sendResponse(res))
        .catch((err: unknown) => sendResponse({ ok: false, error: String(err) } satisfies SubsResponse));
      return true;
    }
    if ((message as SubsProgress)?.type === 'subs:progress' && !sender.tab) {
      for (const id of tabs) browser.tabs.sendMessage(id, message).catch(() => tabs.delete(id));
    }
    return false;
  });
}
