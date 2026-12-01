// Smoke check in Brave (same Chromium engine, different browser). Usage: pnpm build && pnpm test:e2e:brave
import { chromium } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const EXT = resolve('.output/chrome-mv3');
const ctx = await chromium.launchPersistentContext(mkdtempSync(join(process.env.E2E_TMP ?? tmpdir(), 'brave-')), {
  executablePath: '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  headless: true,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
});
const version = ctx.browser()?.version() ?? 'persistent';
const page = ctx.pages().find((p) => p.url().startsWith('about:')) ?? (await ctx.newPage());
const welcome = ctx.pages().some((p) => p.url().includes('welcome.html'));
await page.goto('https://www.youtube.com/watch?v=aircAruvnKk', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => { const p = document.querySelector('#movie_player'); const v = p?.querySelector('video'); return v && v.readyState >= 2 && !p.classList.contains('ad-showing'); }, null, { timeout: 90000 });
await page.waitForTimeout(3000);
const s = await page.evaluate(() => ({ rate: document.querySelector('#movie_player video')?.playbackRate, pill: !!document.querySelector('pace-pill'), label: document.querySelector('pace-remaining')?.shadowRoot?.querySelector('span')?.textContent ?? null }));
const ua = await page.evaluate(() => navigator.userAgent);
console.log(JSON.stringify({ version, ua: ua.slice(0, 120), welcome, ...s }));
await ctx.close();
const ok = s.rate === 1.5 && s.pill && /left · ends/.test(s.label ?? '');
console.log(ok ? 'PASS  Brave: default speed, pill and label work' : 'FAIL  Brave smoke check');
process.exit(ok ? 0 : 1);
