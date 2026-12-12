import { browser } from 'wxt/browser';
import { loadSubtitlesEnabled, watchSubtitlesEnabled } from './enabled';
import { isSubsRequest, type OffscreenRequest, type SubsProgress, type SubsResponse } from './messages';

/**
 * Background side of generated subtitles: creates the offscreen document
 * that runs the speech model, forwards tab requests to it, and relays model
 * download progress back to the tabs that asked. Turning subtitles off
 * closes the document, which frees the model's memory.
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

  watchSubtitlesEnabled((on) => {
    if (on) return;
    tabs.clear();
    void (async () => {
      await creating?.catch(() => undefined);
      if (await browser.offscreen.hasDocument()) await browser.offscreen.closeDocument();
    })().catch(() => undefined);
  });

  browser.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (isSubsRequest(message) && sender.tab?.id !== undefined) {
      const tabId = sender.tab.id;
      // A request that was on its way when the user turned subtitles off must not load the model again.
      loadSubtitlesEnabled()
        .then((on) => {
          if (!on) throw new Error('Subtitles are off');
          tabs.add(tabId);
          return ensureOffscreen();
        })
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
