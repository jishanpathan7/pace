import { defineContentScript } from 'wxt/utils/define-content-script';
import { buildContext, createController, type PlayerElement, type Surface } from '@/lib/controller';
import { listen, post, type ContentToPage } from '@/lib/messages';
import { createPlayerChrome } from '@/lib/player-chrome';
import { DEFAULT_SETTINGS, isValidSpeed, sanitizeSettings, type Settings } from '@/lib/settings';
import { createToastUi } from '@/lib/toast';
import { captionTracks } from '@/lib/subtitles/captions';

/**
 * Runs in the page's own JS world so it can call YouTube's player API
 * (setPlaybackRate, getPlayerResponse). It has no extension APIs: settings
 * arrive from bridge.content.ts through postMessage.
 */
export default defineContentScript({
  matches: ['https://www.youtube.com/*'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    let settings: Settings = DEFAULT_SETTINGS;
    let lastPostedRate: number | null | undefined;

    function findSurface(): Surface {
      const isShort = location.pathname.startsWith('/shorts/');
      // YouTube keeps the hidden watch player in the DOM on /shorts, so pick by URL.
      const player = document.querySelector<PlayerElement>(isShort ? '#shorts-player' : '#movie_player');
      const urlVideoId = isShort
        ? (location.pathname.split('/')[2] ?? null)
        : new URLSearchParams(location.search).get('v');
      return { player, video: player?.querySelector('video') ?? null, isShort, urlVideoId };
    }

    const ui = createToastUi({
      onAddLanguage: (language) => post('to-content', { type: 'add-language', language }),
    });
    const controller = createController({
      findSurface,
      now: () => Date.now(),
      browserLanguages: () => navigator.languages,
      ui,
      onContext: (ctx, decision) =>
        post('to-content', {
          type: 'context',
          ctx,
          decision,
          captions: captionTracks(findSurface().player?.getPlayerResponse?.()),
        }),
      onSaved: (seconds) => post('to-content', { type: 'saved', seconds }),
      onManual: (change) => post('to-content', { type: 'manual', ...change }),
    });
    const chrome = createPlayerChrome((rate) => {
      controller.userSetRate(rate);
      syncChrome();
    });

    function syncChrome(): void {
      const surface = findSurface();
      const ctx = buildContext(surface);
      chrome.sync(surface, {
        showPill: settings.showPill,
        showRemaining: settings.showRemaining,
        isLive: ctx?.isLive ?? false,
      });
      // Badge: show the rate while a video page is open or the miniplayer is playing.
      const onVideoPage = surface.isShort || location.pathname === '/watch';
      const video = surface.video;
      const rate = video && (onVideoPage || !video.paused) ? video.playbackRate : null;
      if (rate !== lastPostedRate) {
        lastPostedRate = rate;
        post('to-content', { type: 'rate', rate });
      }
    }

    listen<ContentToPage>('to-page', (msg) => {
      if (msg.type === 'settings') {
        settings = sanitizeSettings(msg.settings);
        controller.setSettings(settings);
        syncChrome();
      } else if (msg.type === 'set-rate' && isValidSpeed(msg.rate)) {
        controller.userSetRate(msg.rate);
        syncChrome();
      } else if (msg.type === 'offer-remember' && isValidSpeed(msg.speed) && typeof msg.channelId === 'string') {
        const { player } = findSurface();
        if (!player) return;
        const channelName = String(msg.channelName || msg.channelId);
        ui.offerRemember(
          player,
          channelName,
          msg.speed,
          () => post('to-content', { type: 'remember', channelId: msg.channelId, channelName, speed: msg.speed }),
          () => post('to-content', { type: 'dismiss-remember', channelId: msg.channelId }),
        );
      }
    });
    // In case the bridge sent settings before we started listening.
    post('to-content', { type: 'hello' });

    // In-page navigation (YouTube is a single-page app).
    const onNavigate = () => {
      controller.evaluate();
      syncChrome();
    };
    document.addEventListener('yt-navigate-finish', onNavigate);
    document.addEventListener('yt-page-data-updated', onNavigate);
    // Media events don't bubble, but they can be captured at the document.
    document.addEventListener('ratechange', syncChrome, true);
    document.addEventListener('durationchange', syncChrome, true);
    // Fallback, time-saved tracking, and the remaining-time label.
    setInterval(() => {
      controller.tick();
      syncChrome();
    }, 1000);
    // Do not lose the last seconds when the tab closes or hides.
    addEventListener('pagehide', () => controller.flush());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') controller.flush();
    });
  },
});
