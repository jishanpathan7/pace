import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import type { BackgroundMessage } from '@/lib/messages';
import { badgeText } from '@/lib/settings';
import { recordSaved } from '@/lib/storage';
import { registerSubtitlesRelay } from '@/lib/subtitles/relay';

/**
 * Small jobs: open the welcome page on first install, show the current speed
 * as the toolbar badge of each YouTube tab, and be the single writer of
 * time-saved stats (tabs report to it, so parallel tabs never lose seconds).
 */
export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === 'install') void browser.tabs.create({ url: browser.runtime.getURL('/welcome.html') });
  });

  // Experimental generated subtitles: only in builds made with PACE_SUBTITLES=1.
  if (__PACE_SUBTITLES__) registerSubtitlesRelay();

  void browser.action.setBadgeBackgroundColor({ color: '#0f0f0f' });
  void browser.action.setBadgeTextColor?.({ color: '#ffffff' });

  browser.runtime.onMessage.addListener((message: BackgroundMessage, sender) => {
    if (message?.type === 'saved') {
      if (typeof message.seconds === 'number' && message.seconds > 0 && message.seconds < 3600) {
        void recordSaved(message.seconds);
      }
      return;
    }
    const tabId = sender.tab?.id;
    if (message?.type !== 'badge' || tabId === undefined) return;
    const rate = typeof message.rate === 'number' ? message.rate : null;
    void browser.action.setBadgeText({ tabId, text: badgeText(rate) }).catch(() => undefined);
  });
});
