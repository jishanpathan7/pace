// Renders Chrome Web Store images into store/: four 1280x800 screenshots, the 440x280 promo tile
// and the 1400x560 marquee tile. Chromium writes 24-bit PNGs (no alpha), as the store requires.
// Captures the real extension on a real YouTube video (Big Buck Bunny, CC BY 3.0, Blender Foundation).
// Run after `pnpm build`: node scripts/store-assets.mjs   (needs network)
import { chromium } from '@playwright/test';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const EXT = resolve('.output/chrome-mv3');
const OUT = resolve('store');
const VIDEO = 'aqz-KE-bpKQ'; // Big Buck Bunny, Blender Foundation (CC BY 3.0)
mkdirSync(join(OUT, 'screenshots'), { recursive: true });

const profile = mkdtempSync(join(process.env.E2E_TMP ?? tmpdir(), 'pace-store-'));
const ctx = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: true,
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 2, // captures are shown scaled down, so they stay sharp
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
});

let [worker] = ctx.serviceWorkers();
worker ??= await ctx.waitForEvent('serviceworker');
const extId = new URL(worker.url()).host;
const extUrl = (path) => `chrome-extension://${extId}/${path}`;

// Welcome page (opened on install).
const welcome = ctx.pages().find((p) => p.url().includes('welcome.html')) ?? (await ctx.newPage());
if (!welcome.url().includes('welcome.html')) await welcome.goto(extUrl('welcome.html'));
await welcome.setViewportSize({ width: 1280, height: 800 });
await welcome.waitForTimeout(800);
const welcomePng = await welcome.screenshot({ clip: { x: 300, y: 36, width: 680, height: 610 } });

// A week of time saved, so the popup's bars show what they look like in use.
await welcome.evaluate(async () => {
  const pad = (n) => String(n).padStart(2, '0');
  const savedByDay = {};
  [1260, 2280, 840, 3120, 1980, 2700, 1500].forEach((seconds, i) => {
    const d = new Date(Date.now() - (6 - i) * 86_400_000);
    savedByDay[`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`] = seconds;
  });
  await chrome.storage.local.set({ stats: { savedByDay } });
});

// The player with Pace's pill and time-left label.
const page = await ctx.newPage();
await page.goto(`https://www.youtube.com/watch?v=${VIDEO}&t=230s`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(
  () => {
    const p = document.querySelector('#movie_player');
    const v = p?.querySelector('video');
    return !!v && v.readyState >= 2 && !p.classList.contains('ad-showing') && !p.classList.contains('ad-interrupting');
  },
  null,
  { timeout: 90_000 },
);
await page.waitForTimeout(2500);
// The URL starts playback at 3:50. Let a few frames decode, then pause on that scene.
await page.waitForFunction(
  () => {
    const p = document.querySelector('#movie_player');
    const v = p.querySelector('video');
    return v.currentTime > 231 && !v.seeking && v.readyState >= 3 && !p.classList.contains('buffering-mode');
  },
  null,
  { timeout: 30_000 },
).catch(async (err) => {
  console.error(await page.evaluate(() => {
    const p = document.querySelector('#movie_player');
    const v = p.querySelector('video');
    return { t: v.currentTime, paused: v.paused, seeking: v.seeking, rs: v.readyState, cls: p.className, state: p.getPlayerState?.() };
  }));
  throw err;
});
await page.evaluate(() => document.querySelector('#movie_player').pauseVideo());
await page.waitForTimeout(1500);
// Keep YouTube's controls visible for the capture.
const showControls = () => page.evaluate(() => document.querySelector('#movie_player').classList.remove('ytp-autohide'));
const player = page.locator('#movie_player');
await showControls();
await page.waitForTimeout(300);
const playerPng = await player.screenshot();
// Close-up of YouTube's time, Pace's time-left label and the speed pill.
await showControls();
const clip = await page.evaluate(() => {
  const r = (s) => document.querySelector(s).getBoundingClientRect();
  const time = r('#movie_player .ytp-time-display');
  const pill = r('#movie_player pace-pill');
  const bar = r('#movie_player .ytp-chrome-bottom');
  return { x: time.left - 8, y: bar.top + bar.height - 52, width: pill.right - time.left + 16, height: 52 };
});
const barPng = await page.screenshot({ clip });

// Popup, opened as a page and pointed at the YouTube tab.
const tabId = await welcome.evaluate(async () => (await chrome.tabs.query({ url: '*://www.youtube.com/*' }))[0]?.id);
const popupCtxPage = await ctx.newPage();
await popupCtxPage.setViewportSize({ width: 340, height: 300 });
await popupCtxPage.goto(extUrl(`popup.html?tab=${tabId}`));
await popupCtxPage.waitForTimeout(1500);
const popupPng = await popupCtxPage.screenshot({ fullPage: true });
await popupCtxPage.locator('#settings > summary').click();
await popupCtxPage.waitForTimeout(400);
const settingsBox = await popupCtxPage.locator('#settings').evaluate((el) => {
  const r = el.getBoundingClientRect();
  return { x: 0, y: r.top + window.scrollY - 10, width: 340, height: r.height + 22 };
});
const settingsPng = await popupCtxPage.screenshot({ fullPage: true, clip: settingsBox });

// Compose the store images at exactly the store's sizes (1x).
const composer = await chromium.launch({ channel: 'chromium', headless: true });
const canvas = await composer.newPage({ deviceScaleFactor: 1 });
const dataUrl = (buf) => `data:image/png;base64,${buf.toString('base64')}`;
const icon = dataUrl(readFileSync('public/icon/128.png'));
const BASE = `
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #f4f4f5;
         background: radial-gradient(circle at 20% 0%, #2a1714 0%, #121214 55%); overflow: hidden; }
  h1 { margin: 0; font-size: 46px; font-weight: 750; letter-spacing: -0.02em; line-height: 1.1; }
  p { margin: 14px 0 0; font-size: 21px; line-height: 1.45; color: #b4b4bb; }
  .shot { display: block; border-radius: 14px; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.08); }
  .credit { position: absolute; right: 18px; bottom: 12px; font-size: 12px; color: #6b6b73; }
  ul { margin: 26px 0 0; padding: 0; list-style: none; font-size: 20px; line-height: 1.5; color: #d4d4d8; }
  li { padding-left: 26px; position: relative; margin-top: 8px; }
  li::before { content: "›"; position: absolute; left: 4px; color: #ff4d3d; font-weight: 800; }
`;

async function render(path, width, height, body) {
  await canvas.setViewportSize({ width, height });
  await canvas.setContent(`<style>${BASE}</style>${body}`);
  await canvas.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  await canvas.screenshot({ path: join(OUT, path) });
}

const side = (title, text, list, img, imgWidth) => `
  <div style="display:flex;align-items:center;gap:64px;height:800px;padding:0 90px">
    <div style="flex:1">
      <h1>${title}</h1><p>${text}</p>
      ${list ? `<ul>${list.map((l) => `<li>${l}</li>`).join('')}</ul>` : ''}
    </div>
    <img class="shot" src="${img}" style="width:${imgWidth}px">
  </div>`;

await render(
  'screenshots/1-player.png',
  1280,
  800,
  `<div style="padding:58px 90px 0;text-align:center">
     <h1>Every video at your speed</h1>
     <p>Pace sets the speed the moment a video starts. The pill shows it; scroll it to fine-tune.</p>
   </div>
   <img class="shot" src="${dataUrl(playerPng)}" style="width:760px;margin:34px auto 0">
   <img class="shot" src="${dataUrl(barPng)}" style="height:76px;margin:22px auto 0;border-radius:12px;background:#000">
   <div class="credit">Video: Big Buck Bunny © Blender Foundation, CC BY 3.0</div>`,
);
await render(
  'screenshots/2-now-playing.png',
  1280,
  800,
  side(
    'Knows when not to rush',
    'One click to keep a speed for a channel or a whole category.',
    ['Music, Shorts and live streams stay at 1×', 'Short clips stay at 1×', 'Slower for languages you don’t speak', 'Your own changes always win'],
    dataUrl(popupPng),
    420,
  ),
);
await render(
  'screenshots/3-settings.png',
  1280,
  800,
  side(
    'Your rules, your speeds',
    'Set a default, then fine-tune by channel, category and language. Up to 3×.',
    ['Time left at your speed, next to YouTube’s clock', 'Toolbar badge shows the speed', 'No account, no tracking'],
    dataUrl(settingsPng),
    430,
  ),
);
await render(
  'screenshots/4-welcome.png',
  1280,
  800,
  side('Ready in two clicks', 'Pick your speed, pick how Pace applies it. Change anything later from the toolbar.', null, dataUrl(welcomePng), 600),
);

await render(
  'promo-440x280.png',
  440,
  280,
  `<div style="display:flex;align-items:center;gap:22px;height:280px;padding:0 40px">
     <img src="${icon}" style="width:104px;height:104px">
     <div><div style="font-size:46px;font-weight:800;letter-spacing:-0.02em">Pace</div>
     <div style="font-size:19px;color:#b4b4bb;margin-top:4px;line-height:1.3">Auto speed<br>for YouTube</div></div>
   </div>`,
);

await render(
  'marquee-1400x560.png',
  1400,
  560,
  `<div style="display:flex;align-items:center;gap:70px;height:560px;padding:0 80px">
     <div style="flex:1">
       <div style="display:flex;align-items:center;gap:22px">
         <img src="${icon}" style="width:96px;height:96px">
         <div style="font-size:64px;font-weight:800;letter-spacing:-0.03em">Pace</div>
       </div>
       <h1 style="margin-top:30px;font-size:42px">Every YouTube video<br>at your speed</h1>
       <p>Music, Shorts and live stay at 1×. Your rules for the rest.</p>
     </div>
     <div style="width:640px">
       <img class="shot" src="${dataUrl(playerPng)}" style="width:640px">
       <img class="shot" src="${dataUrl(barPng)}" style="height:58px;margin:18px 0 0 auto;border-radius:10px;background:#000">
     </div>
   </div>
   <div class="credit">Video: Big Buck Bunny © Blender Foundation, CC BY 3.0</div>`,
);

await composer.close();
await ctx.close();
console.log(`Wrote store images to ${OUT}`);
