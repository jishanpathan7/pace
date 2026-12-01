import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import {
  listen,
  post,
  type BackgroundMessage,
  type PageToContent,
  type PopupRequest,
  type PopupResponse,
} from '@/lib/messages';
import { primaryLanguage } from '@/lib/language';
import { recordManual, shouldOffer } from '@/lib/remember';
import { isValidSpeed, type Settings } from '@/lib/settings';
import { loadManualLog, loadSettings, saveManualLog, updateSettings, watchSettings } from '@/lib/storage';

const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 100;

/**
 * Isolated-world side: owns extension APIs (storage, popup and background
 * messaging) and relays settings to the page script, and events back.
 */
export default defineContentScript({
  matches: ['https://www.youtube.com/*'],
  runAt: 'document_start',
  async main() {
    let settings: Settings | null = null;
    let lastContext: Omit<NonNullable<PopupResponse>, 'rate'> | null = null;
    let lastRate: number | null = null;
    let manualWrite: Promise<unknown> = Promise.resolve();

    const sendSettings = () => {
      if (settings) post('to-page', { type: 'settings', settings });
    };

    const toBackground = (msg: BackgroundMessage) => {
      browser.runtime.sendMessage(msg).catch(() => undefined); // extension may be reloading
    };

    function onManual(channelId: string, channelName: string, videoId: string, speed: number): void {
      manualWrite = manualWrite
        .then(async () => {
          const log = await loadManualLog();
          const record = recordManual(log[channelId], videoId, speed);
          await saveManualLog({ ...log, [channelId]: record });
          if (settings && shouldOffer(record, channelId, settings)) {
            post('to-page', { type: 'offer-remember', channelId, channelName, speed });
          }
        })
        .catch(() => undefined);
    }

    listen<PageToContent>('to-content', (msg) => {
      switch (msg.type) {
        case 'hello':
          sendSettings();
          break;
        case 'context':
          if (msg.ctx && msg.decision && isValidSpeed(msg.decision.speed)) {
            lastContext = { ctx: msg.ctx, decision: msg.decision };
          }
          break;
        case 'rate':
          if (msg.rate === null || (typeof msg.rate === 'number' && msg.rate > 0 && msg.rate <= 16)) {
            lastRate = msg.rate;
            toBackground({ type: 'badge', rate: msg.rate });
          }
          break;
        case 'saved':
          // One writer (the background) for all tabs, so parallel tabs never overwrite each other.
          if (typeof msg.seconds === 'number' && msg.seconds > 0 && msg.seconds < 3600) {
            toBackground({ type: 'saved', seconds: msg.seconds });
          }
          break;
        case 'manual':
          if (isId(msg.channelId) && isId(msg.videoId) && isValidSpeed(msg.speed)) {
            onManual(msg.channelId, String(msg.channelName || msg.channelId), msg.videoId, msg.speed);
          }
          break;
        case 'remember':
          if (isId(msg.channelId) && isValidSpeed(msg.speed)) {
            const name = String(msg.channelName || msg.channelId).slice(0, 200);
            void updateSettings((s) => ({
              ...s,
              channelOverrides: { ...s.channelOverrides, [msg.channelId]: { name, speed: msg.speed } },
            }));
          }
          break;
        case 'add-language': {
          const language = primaryLanguage(msg.language);
          if (language) void updateSettings((s) => ({ ...s, extraLanguages: [...s.extraLanguages, language] }));
          break;
        }
        case 'dismiss-remember':
          if (isId(msg.channelId)) {
            void updateSettings((s) => ({ ...s, rememberDismissed: [...s.rememberDismissed, msg.channelId] }));
          }
          break;
      }
    });

    browser.runtime.onMessage.addListener((request: PopupRequest, _sender, sendResponse) => {
      if (request?.type === 'get-context') {
        const onVideoPage = /^\/(watch|shorts\/)/.test(location.pathname);
        sendResponse(onVideoPage && lastContext ? { ...lastContext, rate: lastRate } : null);
      } else if (request?.type === 'set-rate' && isValidSpeed(request.rate)) {
        post('to-page', { type: 'set-rate', rate: request.rate });
        sendResponse(true);
      }
      return false;
    });

    watchSettings((next) => {
      settings = next;
      sendSettings();
    });
    settings = await loadSettings();
    sendSettings();
  },
});
