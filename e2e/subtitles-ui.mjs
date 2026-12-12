// Real-flow check of the subtitle overlay's look and placement on YouTube.
// Usage: pnpm build && node e2e/subtitles-ui.mjs <videoId> [--force]
// Checks: centred, inside safe margins, clear of the controls, size follows the player (default,
// theater, small and large windows, fullscreen when headless allows it), popup settings apply live,
// dragging moves and saves the height without pausing the video, and no flicker or jumps.
// Screenshots: e2e/screenshots/subtitles-ui/<videoId>-*.png
import { chromium } from '@playwright/test';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const VIDEO = args.find((a) => !a.startsWith('--')) ?? 'VYtEIRSNSfo';
const FORCE = args.includes('--force');
const EXT = resolve('.output/chrome-mv3');
const OUT = resolve('e2e/screenshots/subtitles-ui');
mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const skip = (name, why) => {
  results.push({ name, ok: null });
  console.log(`SKIP  ${name}  — ${why}`);
};

const profile = process.env.E2E_PROFILE ?? mkdtempSync(join(tmpdir(), 'pace-subs-ui-'));
const ctx = await chromium.launchPersistentContext(profile, {
  headless: true,
  channel: 'chromium',
  args: [
    `--disable-extensions-except=${EXT}`,
    `--load-extension=${EXT}`,
    '--autoplay-policy=no-user-gesture-required',
    '--mute-audio',
    '--enable-unsafe-webgpu',
  ],
  viewport: { width: 1280, height: 800 },
  locale: 'en-US',
});
// A reused profile keeps the cached speech model; YouTube's cookies go, or YouTube may flag the profile.
await ctx.clearCookies();
const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
const extId = new URL(sw.url()).host;
const page = ctx.pages()[0] ?? (await ctx.newPage());
const settingsPage = await ctx.newPage();
await settingsPage.goto(`chrome-extension://${extId}/popup.html`);
await settingsPage.evaluate(() => chrome.storage.local.remove('subtitleStyle'));
// Subtitles are off by default: turn them on with the popup's switch, as a user would.
await settingsPage.waitForSelector('#subtitles', { state: 'attached' });
await settingsPage.evaluate(() => {
  document.getElementById('subtitles').open = true;
});
if (!(await settingsPage.locator('#subs-on').isChecked())) await settingsPage.locator('#subs-on').click();
await page.bringToFront();

/** Everything the checks need, in page pixels. */
function measure() {
  return page.evaluate(() => {
    const p = document.querySelector('#movie_player');
    const pr = p.getBoundingClientRect();
    const host = document.querySelector('pace-subtitles');
    const text = host?.shadowRoot?.querySelector('.text');
    const span = text?.querySelector('span');
    const r = (b) => b && { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height };
    const bar = p.querySelector('.ytp-progress-bar-container')?.getBoundingClientRect();
    const cs = span && getComputedStyle(span);
    return {
      player: r(pr),
      autohide: p.classList.contains('ytp-autohide'),
      fullscreen: p.classList.contains('ytp-fullscreen'),
      theater: !!document.querySelector('ytd-watch-flexy[theater]'),
      on: !!text?.classList.contains('on'),
      content: text?.textContent ?? '',
      text: r(span?.getBoundingClientRect()),
      lines: span ? span.getClientRects().length : 0,
      barTop: bar?.top ?? null,
      fontPx: cs ? parseFloat(cs.fontSize) : 0,
      background: cs?.backgroundColor,
      look: host?.dataset.look,
      paused: p.querySelector('video')?.paused,
    };
  });
}

async function waitPlaying(timeout = 120_000) {
  const deadline = Date.now() + timeout;
  const skipAd = page.locator('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern').first();
  for (;;) {
    const st = await page.evaluate(() => {
      const p = document.querySelector('#movie_player');
      const v = p?.querySelector('video');
      return { ok: !!v && v.readyState >= 2 && !v.paused && !p.classList.contains('ad-showing'), paused: v?.paused, ad: p?.classList.contains('ad-showing'), error: document.querySelector('.ytp-error')?.textContent?.slice(0, 80) ?? null };
    });
    if (st.ok) return;
    if (st.error) throw new Error(`YouTube player error: ${st.error}`);
    if (st.paused) await page.evaluate(() => document.querySelector('#movie_player video')?.play()).catch(() => undefined);
    if (st.ad && (await skipAd.isVisible().catch(() => false))) await skipAd.click({ timeout: 2000 }).catch(() => undefined);
    if (Date.now() > deadline) throw new Error(`video did not play: ${JSON.stringify(st)}`);
    await page.waitForTimeout(1000);
  }
}

// Headless Chromium: YouTube stops playback after about 90 s ("Something went wrong"). Each phase
// starts from a fresh page load, and a stop mid-phase reloads the page (at most 3 times per run).
let reloads = 0;

async function open() {
  await page.goto(`https://www.youtube.com/watch?v=${VIDEO}`);
  await waitPlaying();
  await page.evaluate(() => document.querySelector('#movie_player')?.setPlaybackRate?.(1));
  await waitText(180_000, false);
}

/** Waits until a subtitle line is on screen; returns its measurement. */
async function waitText(timeout = 60_000, recover = true) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const m = await measure();
    if (m.on && m.text?.width > 0) return m;
    const error = await page.evaluate(() => document.querySelector('.ytp-error')?.textContent ?? null);
    if (error && recover && reloads < 3) {
      reloads++;
      console.log('  (YouTube stopped headless playback; reloading the page)');
      await open();
      continue;
    }
    if (error) throw new Error(`YouTube player error: ${error.slice(0, 80)}`);
    if (Date.now() > deadline) throw new Error('no subtitle line appeared');
    await page.waitForTimeout(250);
  }
}

async function controls(shown) {
  if (shown) {
    const m = await measure();
    const x = m.player.left + m.player.width / 2;
    const y = m.player.top + m.player.height * 0.35;
    await page.mouse.move(x, y);
    await page.mouse.move(x + 7, y + 5);
    await page.waitForTimeout(700);
  } else {
    await page.mouse.move(2, 2);
    await page.waitForTimeout(3800); // YouTube hides its controls after about 3 s
  }
}

const clip = (r) => ({ x: r.left, y: r.top, width: r.width, height: r.height });

const expectedFont = (m, size = 1) =>
  Math.round(Math.min(80, Math.max(12, Math.min(m.player.height * 0.042, m.player.width * 0.03) * size)));

/** Placement checks for one situation. */
async function placement(label, { controlsShown, size = 1 }) {
  await controls(controlsShown);
  const m = await waitText();
  const pc = m.player.left + m.player.width / 2;
  const tc = m.text.left + m.text.width / 2;
  const fontOk = Math.abs(m.fontPx - expectedFont(m, size)) <= 1;
  const inside =
    m.text.left >= m.player.left + m.player.width * 0.05 &&
    m.text.right <= m.player.right - m.player.width * 0.05 &&
    m.text.top >= m.player.top + m.player.height * 0.05;
  const gap = m.player.bottom - m.text.bottom;
  const clear = controlsShown ? m.barTop !== null && m.text.bottom <= m.barTop - 2 : gap >= m.player.height * 0.025 && gap <= m.player.height * 0.04 + 2;
  check(
    `${label}: centred, inside, ${controlsShown ? 'above the progress bar' : 'near the bottom'}, size ${Math.round(size * 100)}%`,
    Math.abs(tc - pc) <= 1.5 && inside && clear && fontOk,
    `player ${Math.round(m.player.width)}×${Math.round(m.player.height)}, font ${m.fontPx}px (want ${expectedFont(m, size)}), off-centre ${(tc - pc).toFixed(1)}px, ` +
      (controlsShown ? `${m.barTop === null ? 'no bar' : Math.round(m.barTop - m.text.bottom) + 'px above bar'}` : `${Math.round(gap)}px from bottom`) +
      `, ${m.lines} line(s)`,
  );
  await page.screenshot({ path: join(OUT, `${VIDEO}-${label.replace(/\W+/g, '-')}-${controlsShown ? 'controls' : 'clean'}.png`), clip: clip(m.player) });
  return m;
}

/** Records every animation frame for `ms`: on/off, words, and the text box's bottom edge. */
async function record(ms) {
  return page.evaluate(
    (ms) =>
      new Promise((done) => {
        const frames = [];
        const t0 = performance.now();
        const tick = () => {
          const host = document.querySelector('pace-subtitles');
          const text = host?.shadowRoot?.querySelector('.text');
          const span = text?.querySelector('span');
          const b = span?.getBoundingClientRect();
          frames.push({
            t: performance.now() - t0,
            on: !!text?.classList.contains('on'),
            words: text?.textContent ?? '',
            bottom: b && b.height ? Math.round(b.bottom * 10) / 10 : null,
            autohide: document.querySelector('#movie_player')?.classList.contains('ytp-autohide'),
          });
          if (performance.now() - t0 < ms) requestAnimationFrame(tick);
          else done(frames);
        };
        requestAnimationFrame(tick);
      }),
    ms,
  );
}

async function setStyle(change) {
  await settingsPage.evaluate(async (change) => {
    for (const [id, value] of Object.entries(change.sliders ?? {})) {
      const input = document.getElementById(id);
      input.value = String(value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (change.look) document.querySelector(`#subs-look [data-look="${change.look}"]`).click();
    if (change.reset) document.getElementById('subs-reset').click();
    await new Promise((r) => setTimeout(r, 300));
  }, change);
  await page.waitForTimeout(400);
}

try {
  await page.goto('https://www.youtube.com/robots.txt');
  await page.evaluate((f) => (f ? localStorage.setItem('pace-subtitles', 'force') : localStorage.removeItem('pace-subtitles')), FORCE);
  await open();
  console.log(`video ${VIDEO}: subtitles on screen`);

  // Popup section exists (experimental build) and opens.
  const popupOk = await settingsPage.evaluate(() => {
    const d = document.getElementById('subtitles');
    if (!d) return false;
    d.open = true;
    return (
      document.getElementById('subs-on')?.checked === true &&
      document.getElementById('subs-style')?.hidden === false &&
      document.querySelectorAll('#subs-look [role="radio"]').length === 3
    );
  });
  check('popup: switch on, style settings shown', popupOk);
  await settingsPage.setViewportSize({ width: 340, height: 720 });
  await settingsPage.screenshot({ path: join(OUT, 'popup-subtitles.png'), fullPage: true });

  // 1. Default player.
  await placement('default', { controlsShown: false });
  await placement('default', { controlsShown: true });

  // 2. Steady watching: no flicker, no jumps (controls hidden, nothing changes for 20 s).
  await controls(false);
  const frames = await record(15_000);
  let flickers = 0;
  let jumps = 0;
  let swaps = 0;
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1];
    const b = frames[i];
    if (a.on && b.on && a.words !== b.words) swaps++;
    if (a.on && b.on && a.bottom !== null && b.bottom !== null && a.autohide === b.autohide && Math.abs(a.bottom - b.bottom) > 1) jumps++;
    if (a.on && !b.on) {
      const back = frames.findIndex((f, j) => j > i && f.on);
      if (back !== -1 && frames[back].t - b.t < 250) flickers++;
    }
  }
  const shownShare = frames.filter((f) => f.on).length / frames.length;
  check('steady: no flicker (off-and-on within 250 ms)', flickers === 0, `${flickers} flicker(s), ${swaps} line change(s), on screen ${Math.round(shownShare * 100)}% of ${frames.length} frames`);
  check('steady: text bottom never jumps', jumps === 0, `${jumps} jump(s)`);

  // 3. Theater mode, then a large window, then a small one.
  await open();
  await controls(true);
  await page.locator('.ytp-size-button').click();
  await page.waitForTimeout(1200);
  const theater = await measure();
  if (theater.theater) {
    await placement('theater', { controlsShown: false });
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(1200);
    await placement('theater-1080p', { controlsShown: false });
    await placement('theater-1080p', { controlsShown: true });
    await controls(true);
    await page.locator('.ytp-size-button').click();
    await page.waitForTimeout(1200);
  } else {
    skip('theater placement', 'theater button did not switch modes');
  }
  await page.setViewportSize({ width: 700, height: 600 });
  await page.waitForTimeout(1500);
  await placement('small-window', { controlsShown: false });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(1500);

  // 4. Fullscreen (headless Chromium may refuse it).
  await open();
  await controls(true);
  await page.locator('.ytp-fullscreen-button').click().catch(() => undefined);
  await page.waitForTimeout(1500);
  if ((await measure()).fullscreen) {
    await placement('fullscreen', { controlsShown: false });
    await placement('fullscreen', { controlsShown: true });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1200);
  } else {
    skip('fullscreen placement', 'headless Chromium did not enter fullscreen');
  }

  // 5. Settings from the popup apply live.
  await open();
  await setStyle({ look: 'classic', sliders: { 'subs-size': 150, 'subs-background': 30 } });
  const classic = await placement('classic-150', { controlsShown: false, size: 1.5 });
  check('popup: Classic look and 30% background applied', classic.look === 'classic' && /0\.3\)$/.test(classic.background ?? ''), `look=${classic.look}, background=${classic.background}`);
  await setStyle({ look: 'outline', sliders: { 'subs-size': 100 } });
  const outline = await placement('outline', { controlsShown: false });
  check('popup: Outline look has no box', outline.look === 'outline' && /rgba\(0, 0, 0, 0\)|transparent/.test(outline.background ?? ''), `background=${outline.background}`);
  await setStyle({ look: 'pace', sliders: { 'subs-position': 20 } });
  await controls(false);
  const raised = await waitText();
  const raisedBy = (raised.player.bottom - raised.text.bottom) / raised.player.height;
  check('popup: Height 20% raises the text', Math.abs(raisedBy - 0.23) < 0.02, `bottom at ${Math.round(raisedBy * 100)}% of the player height (want 23%)`);
  await page.screenshot({ path: join(OUT, `${VIDEO}-raised.png`), clip: clip(raised.player) });
  await setStyle({ reset: true });

  await open();
  // 6. Drag the text up 80 px: it follows the pointer, stays where dropped, and the video keeps playing.
  // Hovering shows YouTube's controls, which lift the text: grab it where it is after the lift.
  await controls(true);
  const before = await waitText();
  const x = before.text.left + before.text.width / 2;
  const y = before.text.top + before.text.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(x, y - i * 10);
  const during = await measure();
  await page.mouse.up();
  const saved = await settingsPage.evaluate(async () => (await chrome.storage.local.get('subtitleStyle')).subtitleStyle?.position ?? 0);
  await controls(false);
  const dropped = await waitText();
  const followed = before.text.bottom - during.text.bottom;
  const stayed = (dropped.player.bottom - dropped.text.bottom) - (before.player.bottom - before.text.bottom);
  check(
    'drag: text follows the pointer, stays where dropped, height saved, video keeps playing',
    Math.abs(followed - 80) <= 3 && Math.abs(stayed - 80) <= 3 && saved > 0 && dropped.paused === false,
    `followed ${Math.round(followed)}px, stayed ${Math.round(stayed)}px higher, saved position ${saved}, paused=${dropped.paused}`,
  );
  await page.screenshot({ path: join(OUT, `${VIDEO}-dragged.png`), clip: clip(dropped.player) });
  await setStyle({ reset: true });
} catch (err) {
  check('run finished', false, String(err));
  await page.screenshot({ path: join(OUT, `${VIDEO}-error.png`) }).catch(() => undefined);
} finally {
  await ctx.close();
}

if (reloads) console.log(`(${reloads} reload(s) after YouTube stopped headless playback)`);
const failed = results.filter((r) => r.ok === false).length;
const skipped = results.filter((r) => r.ok === null).length;
console.log(`\n${results.length - failed - skipped}/${results.length} passed${skipped ? `, ${skipped} skipped` : ''}`);
process.exit(failed ? 1 : 0);
