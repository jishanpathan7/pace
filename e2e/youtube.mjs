// Real-flow check: loads the built extension into Chromium and drives live YouTube.
// Usage: pnpm build && pnpm test:e2e   (needs network; YouTube may show consent or bot checks)
import { chromium } from '@playwright/test';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const EXT = resolve('.output/chrome-mv3');
const SHOTS = resolve('e2e/screenshots');
mkdirSync(SHOTS, { recursive: true });
const VIDEO_A = 'aircAruvnKk'; // 3Blue1Brown, Education
const VIDEO_B = 'IHZwWFHWa-w'; // 3Blue1Brown, Education (same channel)
const MUSIC = 'dQw4w9WgXcQ'; // Music
const SHORT_CLIP = 'jNQXAC9IVRw'; // "Me at the zoo", 19 s, Film & Animation
// Hindi interview: auto-captions "hi" only, no dubbed audio tracks (checked with curl, Dec 2026). A video with
// an English auto-dub (e.g. X3u_C-DekWI) plays English to this en-US browser, so it is rightly not capped.
const HINDI = '3CntDXz7jok';
const watch = (id) => `https://www.youtube.com/watch?v=${id}`;

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};

const profile = mkdtempSync(join(process.env.E2E_TMP ?? tmpdir(), 'pace-e2e-'));
const ctx = await chromium.launchPersistentContext(profile, {
  headless: true,
  channel: 'chromium', // the default headless shell cannot load extensions
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  viewport: { width: 1280, height: 800 },
  locale: 'en-US',
});

const page = ctx.pages()[0] ?? (await ctx.newPage());

async function state() {
  return page.evaluate(() => {
    const player = document.querySelector('#movie_player');
    const video = player?.querySelector('video');
    const pill = document.querySelector('pace-pill')?.shadowRoot?.querySelector('button');
    const label = document.querySelector('pace-remaining')?.shadowRoot?.querySelector('span');
    return {
      id: player?.getVideoData?.()?.video_id,
      rate: video?.playbackRate,
      paused: video?.paused,
      pill: pill?.textContent?.replace('▶▶', '') ?? null,
      pillInControls: document.querySelector('pace-pill')?.parentElement?.classList.contains('ytp-right-controls') ?? false,
      label: label?.textContent ?? null,
      toast: document.querySelector('pace-toast')?.shadowRoot?.textContent?.replace(/\s+/g, ' ').slice(-80) ?? null,
    };
  });
}

async function waitForContent(videoId, timeout = 90_000) {
  await page.waitForFunction(
    (id) => {
      const p = document.querySelector('#movie_player');
      const v = p?.querySelector('video');
      return p?.getVideoData?.()?.video_id === id && v && !p.classList.contains('ad-showing') && v.readyState >= 2;
    },
    videoId,
    { timeout },
  );
  await page.waitForTimeout(2500); // let a tick or two run
}

async function spaNavigate(videoId) {
  // YouTube's router treats popstate like back/forward: no page reload.
  await page.evaluate((url) => {
    history.pushState({}, '', url);
    dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  }, watch(videoId));
  await waitForContent(videoId);
}

async function pressSlower() {
  await page.locator('#movie_player').focus();
  await page.keyboard.press('Shift+Comma');
}

try {
  // 0. Welcome page opens on install and saves choices
  let welcome = ctx.pages().find((p) => p.url().includes('welcome.html'));
  if (!welcome) {
    welcome = await ctx
      .waitForEvent('page', { predicate: (p) => p.url().includes('welcome.html'), timeout: 5000 })
      .catch(() => undefined);
  }
  check('welcome page opens on install', !!welcome, welcome?.url());
  const extId = new URL(welcome.url()).host;
  await welcome.waitForLoadState();
  await welcome.setViewportSize({ width: 900, height: 1100 });
  await welcome.getByRole('radio', { name: /^2× Fast/ }).click();
  await welcome.waitForTimeout(300);
  let stored = await welcome.evaluate(() => chrome.storage.sync.get('settings'));
  check('welcome saves the chosen speed (2x)', stored.settings?.defaultSpeed === 2, JSON.stringify(stored.settings?.defaultSpeed));
  await welcome.getByRole('radio', { name: /^Most popular 1\.5×/ }).click();
  await welcome.waitForTimeout(300);
  await welcome.screenshot({ path: join(SHOTS, '0-welcome.png'), fullPage: true });

  // 1. Video A at default 1.5x, pill and remaining-time label in the control bar, badge
  await page.bringToFront();
  await page.goto(watch(VIDEO_A), { waitUntil: 'domcontentloaded' });
  await waitForContent(VIDEO_A);
  let s = await state();
  check('video plays at default 1.5x', s.rate === 1.5, JSON.stringify(s));
  check('speed pill sits in YouTube controls and shows 1.5×', s.pillInControls && s.pill === '1.5×', s.pill);
  check('remaining label shows time left at speed', /^\d+:\d{2} left · ends /.test(s.label ?? ''), s.label);
  const tabId = await welcome.evaluate(async () => (await chrome.tabs.query({ url: 'https://www.youtube.com/*' }))[0]?.id);
  let badge = await welcome.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId);
  check('toolbar badge shows 1.5', badge === '1.5', JSON.stringify(badge));
  await page.screenshot({ path: join(SHOTS, '1-player.png'), clip: { x: 0, y: 470, width: 900, height: 100 } });

  // 2. Manual change with YouTube's "<" is kept
  await pressSlower();
  await page.waitForTimeout(4000);
  s = await state();
  check('manual "<" (1.25x) is kept, pill follows', s.rate === 1.25 && s.pill === '1.25×', JSON.stringify(s));

  // 3. Music at 1x
  await page.goto(watch(MUSIC), { waitUntil: 'domcontentloaded' });
  await waitForContent(MUSIC);
  s = await state();
  badge = await welcome.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId);
  check('music plays at 1x, badge empty', s.rate === 1 && badge === '', `${JSON.stringify(s)} badge=${JSON.stringify(badge)}`);
  check('at 1x the label shows only the end time', /^ends /.test(s.label ?? ''), s.label);

  // 3b. Short clip (< 3 min) at 1x
  await page.goto(watch(SHORT_CLIP), { waitUntil: 'domcontentloaded' });
  await waitForContent(SHORT_CLIP);
  s = await state();
  check('19-second clip plays at 1x (short-video rule)', s.rate === 1, JSON.stringify(s));

  // 3c. Other language: capped at 1.25x, "I understand Hindi" lifts it
  await page.goto(watch(HINDI), { waitUntil: 'domcontentloaded' });
  await waitForContent(HINDI).catch(() => {});
  await page.waitForFunction(() => document.querySelector('pace-toast')?.shadowRoot?.textContent?.includes('I understand'), null, {
    timeout: 10_000,
  }).catch(() => {});
  s = await state();
  check('Hindi video is capped at 1.25x with an explanation', s.rate === 1.25 && /Hindi isn't one of your languages/.test(s.toast ?? ''), JSON.stringify(s));
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SHOTS, '1b-language.png'), clip: { x: 0, y: 60, width: 900, height: 120 } });
  await page.locator('pace-toast button', { hasText: 'I understand Hindi' }).click().catch(() => {});
  await page.waitForTimeout(1500);
  s = await state();
  stored = await welcome.evaluate(() => chrome.storage.sync.get('settings'));
  check('"I understand Hindi" adds the language and lifts the cap to 1.5x', s.rate === 1.5 && stored.settings.extraLanguages?.includes('hi'), `${JSON.stringify(s)} ${JSON.stringify(stored.settings.extraLanguages)}`);

  // 4. Smart remember: same manual speed on a second video of the channel → offer
  await spaNavigate(VIDEO_B);
  s = await state();
  check('in-page navigation to video B re-applies 1.5x', s.rate === 1.5, JSON.stringify(s));
  await pressSlower();
  await page.waitForFunction(() => document.querySelector('pace-toast')?.shadowRoot?.textContent?.includes('Remember'), null, {
    timeout: 8000,
  });
  s = await state();
  check('offer "Always 1.25× for 3Blue1Brown?" appears', /Always 1\.25× for 3Blue1Brown\?/.test(s.toast ?? ''), s.toast);
  await page.waitForTimeout(400); // let the fade-in finish
  await page.screenshot({ path: join(SHOTS, '2-remember.png'), clip: { x: 0, y: 60, width: 900, height: 120 } });
  await page.locator('pace-toast button', { hasText: 'Remember' }).click();
  await page.waitForTimeout(800);
  stored = await welcome.evaluate(() => chrome.storage.sync.get('settings'));
  const overrides = Object.values(stored.settings?.channelOverrides ?? {});
  check(
    'Remember saves 1.25x for the channel',
    overrides.length === 1 && overrides[0].name === '3Blue1Brown' && overrides[0].speed === 1.25,
    JSON.stringify(overrides),
  );
  s = await state();
  check('confirmation toast shows', /Saved\. 3Blue1Brown plays at 1\.25×/.test(s.toast ?? ''), s.toast);

  // 5. Pill: click = next preset, scroll up = +0.05, double-click = 1x
  const pill = page.locator('pace-pill button');
  await pill.click();
  await page.waitForTimeout(300);
  s = await state();
  check('pill click steps 1.25 → 1.5', s.rate === 1.5 && s.pill === '1.5×', JSON.stringify(s));
  await pill.hover();
  await page.mouse.wheel(0, -40);
  await page.waitForTimeout(300);
  s = await state();
  check('pill scroll up fine-tunes to 1.55', s.rate === 1.55, JSON.stringify(s));
  await pill.dblclick();
  await page.waitForTimeout(300);
  s = await state();
  check('pill double-click resets to 1x, video keeps playing', s.rate === 1 && !s.paused, JSON.stringify(s));
  await page.waitForTimeout(3000);
  s = await state();
  check('pill pick holds', s.rate === 1, JSON.stringify(s));

  // 6. Popup "Now playing" (popup opened as a page, pointed at the YouTube tab)
  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 340, height: 700 });
  await popup.goto(`chrome-extension://${extId}/popup.html?tab=${tabId}`);
  await popup.waitForTimeout(800);
  const channel = await popup.locator('#now-channel').textContent();
  const always = await popup.locator('#now-always').isChecked();
  check('popup shows Now playing with channel, "Always" on', channel === '3Blue1Brown' && always, `${channel} always=${always}`);
  await popup.screenshot({ path: join(SHOTS, '3-popup-now.png'), fullPage: true });
  await popup.locator('#now-chips').getByRole('radio', { name: '2×' }).click();
  await page.waitForTimeout(1500);
  s = await state();
  stored = await welcome.evaluate(() => chrome.storage.sync.get('settings'));
  check(
    'popup chip sets 2x on the video and updates the channel speed',
    s.rate === 2 && Object.values(stored.settings.channelOverrides)[0]?.speed === 2,
    `${JSON.stringify(s)} ${JSON.stringify(stored.settings.channelOverrides)}`,
  );
  await popup.locator('#now-always').uncheck();
  await page.waitForTimeout(800);
  stored = await welcome.evaluate(() => chrome.storage.sync.get('settings'));
  check('unchecking "Always" removes the channel speed', Object.keys(stored.settings.channelOverrides).length === 0);

  // 6b. Category speed from "Now playing"
  await popup.reload();
  await popup.waitForTimeout(800);
  const meta = await popup.locator('#now-meta').textContent();
  check('popup shows what Pace knows (category, length, language)', /Education · \d+ min · English/.test(meta ?? ''), meta);
  // Unchecking the channel speed sent the video back to its rules, so the category gets the current speed.
  const rateBefore = (await state()).rate;
  await popup.locator('#now-category').check();
  await page.waitForTimeout(800);
  stored = await welcome.evaluate(() => chrome.storage.sync.get('settings'));
  // The popup refreshes its context once a second; wait for the next refresh.
  await popup.waitForFunction(() => document.querySelector('#now-reason')?.textContent === 'Education speed', null, { timeout: 3000 }).catch(() => undefined);
  const reason = await popup.locator('#now-reason').textContent();
  check('"Always X for Education videos" saves a category speed', stored.settings.categorySpeeds?.Education === rateBefore && reason === 'Education speed', `rate=${rateBefore} ${JSON.stringify(stored.settings.categorySpeeds)} reason=${reason}`);
  await popup.locator('#now-category').uncheck();
  await page.waitForTimeout(500);

  // 7. Default speed above YouTube's cap, from Settings
  await popup.locator('#settings > summary').click();
  await popup.locator('#default-speed').getByRole('radio', { name: '2.5×' }).click();
  await page.waitForTimeout(5000);
  s = await state();
  check('default 2.5x applies and holds', s.rate === 2.5, JSON.stringify(s));
  await popup.screenshot({ path: join(SHOTS, '4-popup-settings.png'), fullPage: true });

  // 8. Player toggles
  await popup.locator('#pill').uncheck();
  await popup.locator('#remaining').uncheck();
  await page.waitForTimeout(1500);
  s = await state();
  check('turning off pill and label removes them', s.pill === null && s.label === null, JSON.stringify(s));
  await popup.locator('#pill').check();
  await popup.locator('#remaining').check();
  await page.waitForTimeout(1500);
  s = await state();
  check('turning them on brings them back', s.pill === '2.5×' && !!s.label, JSON.stringify(s));

  // 9. Suggest mode
  await popup.getByRole('radio', { name: 'Suggest' }).click();
  await page.goto(watch(VIDEO_A), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('pace-toast')?.shadowRoot?.textContent?.includes('Play at'), null, {
    timeout: 90_000,
  });
  s = await state();
  check('suggest mode does not apply the default (2.5x) before a pick', s.rate !== 2.5, JSON.stringify(s));
  await page.locator('pace-toast button', { hasText: '2×' }).click();
  await page.waitForTimeout(3000);
  s = await state();
  check('suggest pick (2x) applies, video keeps playing', s.rate === 2 && !s.paused, JSON.stringify(s));

  // 10. Time saved: weekly bars and totals (play ~17s at 2x, then hide the tab to flush)
  await page.waitForTimeout(17_000);
  await popup.bringToFront();
  await popup.reload();
  await popup.waitForTimeout(800);
  const week = await popup.locator('#week-total').textContent();
  const todayBar = await popup.locator('#bars .today').evaluate((el) => el.style.height);
  check('weekly time saved shows, today bar is filled', week !== '0s' && todayBar !== '0%', `${week} bar=${todayBar}`);
  await popup.screenshot({ path: join(SHOTS, '5-popup-stats.png'), fullPage: true });

  // 11. Dark mode screenshots (popup and welcome)
  await popup.emulateMedia({ colorScheme: 'dark' });
  await popup.screenshot({ path: join(SHOTS, '6-popup-dark.png'), fullPage: true });
  await welcome.emulateMedia({ colorScheme: 'dark' });
  await welcome.screenshot({ path: join(SHOTS, '7-welcome-dark.png'), fullPage: true });
  const darkBg = await popup.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check('popup switches to dark colors', darkBg === 'rgb(24, 24, 24)', darkBg);

  // 12. Small player: label never squeezes YouTube's controls, pill stays
  await page.bringToFront();
  // The label must never squeeze YouTube's own controls: compare widths with and without it.
  const squeeze = () =>
    page.evaluate(() => {
      const label = document.querySelector('pace-remaining');
      const time = document.querySelector('#movie_player .ytp-time-display');
      const right = document.querySelector('#movie_player .ytp-right-controls');
      if (!label?.isConnected) return { shown: false, squeezed: false };
      const withLabel = [time.getBoundingClientRect().width, right.getBoundingClientRect().width];
      const parent = label.parentElement;
      const next = label.nextSibling;
      label.remove();
      const without = [time.getBoundingClientRect().width, right.getBoundingClientRect().width];
      parent.insertBefore(label, next);
      return { shown: true, squeezed: withLabel.some((w, i) => w < without[i] - 1), withLabel, without };
    });
  const shownAt = {};
  for (const width of [1280, 700, 600, 480]) {
    await page.setViewportSize({ width, height: 700 });
    await page.waitForTimeout(2000);
    const r = await squeeze();
    shownAt[width] = r.shown;
    check(`at ${width}px the label never squeezes YouTube's controls`, !r.squeezed, JSON.stringify(r));
  }
  s = await state();
  check('large player shows the label; small player keeps the pill', shownAt[1280] && !!s.pill, JSON.stringify({ shownAt, pill: s.pill }));
  await page.setViewportSize({ width: 1280, height: 800 });

  // 13. Shorts: 1x, no pill; with the switch off they get the default
  await popup.getByRole('radio', { name: 'Auto' }).click();
  await page.goto('https://www.youtube.com/shorts', { waitUntil: 'domcontentloaded' });
  await page.waitForURL(/\/shorts\/[\w-]+/, { timeout: 30_000 });
  await page.waitForFunction(() => (document.querySelector('#shorts-player video')?.readyState ?? 0) >= 2, null, { timeout: 30_000 });
  await page.waitForTimeout(2500);
  let shorts = await page.evaluate(() => ({ rate: document.querySelector('#shorts-player video')?.playbackRate, pill: !!document.querySelector('#shorts-player pace-pill') }));
  check('Shorts play at 1x without the pill', shorts.rate === 1 && !shorts.pill, JSON.stringify(shorts));
  if (!(await popup.locator('#settings').evaluate((d) => d.open))) await popup.locator('#settings > summary').click();
  await popup.locator('#shorts').uncheck();
  await page.waitForTimeout(2000);
  shorts = await page.evaluate(() => ({ rate: document.querySelector('#shorts-player video')?.playbackRate }));
  const shortCtx = await welcome.evaluate(async (id) => chrome.tabs.sendMessage(id, { type: 'get-context' }), tabId);
  // The Short is random: it can be music (1x) or in a language the browser doesn't list (capped
  // at 1.25x). Either way the short-video rule must not catch it.
  const expected = shortCtx?.ctx?.isMusic ? 1 : shortCtx?.decision?.reason === 'language' ? 1.25 : 2.5;
  check(
    'with "Keep Shorts at 1×" off, Shorts follow the other rules (not the short-video rule)',
    shorts.rate === expected && shortCtx?.decision?.reason !== 'short-clip' && shortCtx?.decision?.reason !== 'shorts',
    `${JSON.stringify(shorts)} ${JSON.stringify(shortCtx?.decision)} music=${shortCtx?.ctx?.isMusic}`,
  );
} catch (err) {
  check('run completed', false, String(err).split('\n')[0]);
  await page.screenshot({ path: join(SHOTS, 'error.png') }).catch(() => {});
} finally {
  await ctx.close();
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
