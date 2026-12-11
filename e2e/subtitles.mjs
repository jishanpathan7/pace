// Real-flow check for the experimental generated subtitles.
// Usage: PACE_SUBTITLES=1 pnpm build && node e2e/subtitles.mjs [videoId] [--force] [--seconds 60]
// --force runs on a video that has captions, so our output can be compared with YouTube's.
// Live streams are detected from the page: seeking back uses the stream's rewind buffer, and the
// 1.5× check is skipped (Pace keeps live streams at 1×).
// Needs network: YouTube, plus Hugging Face for the speech model on first run.
import { chromium } from '@playwright/test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const VIDEO = args.find((a) => !a.startsWith('--')) ?? 'X3u_C-DekWI'; // Hindi podcast (has Hindi auto-captions)
const FORCE = args.includes('--force');
const SECONDS = Number(args[args.indexOf('--seconds') + 1]) || 60;
const START = Number(args[args.indexOf('--start') + 1]) || 0;
const MODEL = args.includes('--small') ? 'small' : 'base';
const EXT = resolve('.output-subtitles/chrome-mv3');
const OUT = resolve('e2e/screenshots/subtitles');
mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
/** A check that could not run here: reported, never counted as passed. */
const skip = (name, why) => {
  results.push({ name, ok: null });
  console.log(`SKIP  ${name}  — ${why}`);
};

// E2E_PROFILE keeps the browser profile between runs, so the speech model is downloaded once.
const profile = process.env.E2E_PROFILE ?? mkdtempSync(join(process.env.E2E_TMP ?? tmpdir(), 'pace-subs-'));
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
const page = ctx.pages()[0] ?? (await ctx.newPage());
page.on('console', (m) => m.text().includes('[Pace subtitles]') && console.log('  page:', m.text()));
for (const w of ctx.serviceWorkers()) w.on('console', (m) => console.log('  sw:', m.text()));

const watch = `https://www.youtube.com/watch?v=${VIDEO}${START ? `&t=${START}s` : ''}`;

async function snapshot() {
  return page.evaluate(() => {
    const p = document.querySelector('#movie_player');
    const v = p?.querySelector('video');
    const host = document.querySelector('pace-subtitles');
    const root = host?.shadowRoot;
    const text = root?.querySelector('.text');
    const status = root?.querySelector('.status');
    return {
      t: v?.currentTime ?? 0,
      rate: v?.playbackRate ?? 1,
      paused: v?.paused ?? true,
      ad: p?.classList.contains('ad-showing') ?? false,
      text: text?.classList.contains('on') ? text.textContent : null,
      status: status && !status.hidden ? status.textContent : null,
      data: host ? { ...host.dataset } : null,
      tracks: p?.getPlayerResponse?.()?.captions?.playerCaptionsTracklistRenderer?.captionTracks?.length ?? 0,
      live: p?.getPlayerResponse?.()?.videoDetails?.isLive === true,
      error: document.querySelector('.ytp-error')?.textContent?.slice(0, 80) ?? null,
    };
  });
}

/** Waits until the video plays (not an ad), clicking "Skip" when YouTube offers it. */
async function waitPlaying(timeout = 240_000) {
  const deadline = Date.now() + timeout;
  const skip = page.locator('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern').first();
  for (;;) {
    const st = await page.evaluate(() => {
      const p = document.querySelector('#movie_player');
      const v = p?.querySelector('video');
      return {
        ready: !!v && v.readyState >= 2 && !v.paused,
        paused: v?.paused ?? true,
        ad: p?.classList.contains('ad-showing') ?? false,
        state: p?.getPlayerState?.(),
        t: v?.currentTime,
        rs: v?.readyState,
        err: document.querySelector('.ytp-error')?.textContent?.slice(0, 80) ?? null,
      };
    });
    if (st.ready && !st.ad) return;
    // Headless Chromium sometimes leaves an ad (or the video after it) paused.
    if (st.paused) await page.evaluate(() => document.querySelector('#movie_player video')?.play()).catch(() => undefined);
    // YouTube ignores script clicks on "Skip"; a real (trusted) click works once the countdown ends.
    if (st.ad && (await skip.isVisible().catch(() => false))) await skip.click({ timeout: 2000 }).catch(() => undefined);
    if (Date.now() > deadline) throw new Error(`video did not play (ads or bot check): ${JSON.stringify(st)}`);
    await page.waitForTimeout(1000);
  }
}

try {
  // A reused profile keeps the cached speech model; YouTube's cookies go, or YouTube may flag the profile.
  await ctx.clearCookies();
  await page.goto('https://www.youtube.com/robots.txt');
  await page.evaluate(
    ([f, m]) => {
      if (f) localStorage.setItem('pace-subtitles', 'force');
      else localStorage.removeItem('pace-subtitles');
      localStorage.setItem('pace-subtitles-model', m);
    },
    [FORCE, MODEL],
  );
  await page.goto(watch);
  await waitPlaying();
  // Pace may cap the speed; start at 1× so the first phrases are clean.
  await page.evaluate(() => document.querySelector('#movie_player')?.setPlaybackRate?.(1));
  const first = await snapshot();
  const LIVE = first.live;
  console.log(`video ${VIDEO}: ${LIVE ? 'LIVE, ' : ''}${first.tracks} caption track(s), force=${FORCE}`);

  // 1. Overlay appears and the model loads (first run downloads it).
  await page.waitForSelector('pace-subtitles', { state: 'attached', timeout: 30_000 });
  check('overlay attached to the player', true);
  const loadStart = Date.now();
  let lastStatus = '';
  while (Date.now() - loadStart < 900_000) { // first run downloads the model
    const s = await snapshot();
    const shortStatus = s.status?.replace(/\d+%/, (m) => `${Math.floor(parseInt(m) / 10) * 10}%`);
    if (shortStatus && shortStatus !== lastStatus) console.log(`  status: ${(lastStatus = shortStatus)}`);
    if (Number(s.data?.cues) > 0) break;
    // Headless Chromium: YouTube can stop playback for automated browsers. Fail fast, not after 15 min.
    if (s.error) throw new Error(`YouTube player error: ${s.error}`);
    if ((Date.now() - loadStart) % 15000 < 1000) console.log('  debug:', JSON.stringify(s.data), 't=', s.t.toFixed(1), 'paused=', s.paused);
    await page.waitForTimeout(1000);
  }
  const ready = await snapshot();
  if (LIVE) check('content script sees the stream as live', ready.data?.live === 'true', `data-live=${ready.data?.live}`);
  check('first subtitles produced', Number(ready.data?.cues) > 0, `after ${Math.round((Date.now() - loadStart) / 1000)} s, device=${ready.data?.device}, language=${ready.data?.language}`);
  await page.screenshot({ path: join(OUT, 'first-cue.png') });

  // 2. Watch: sample what is on screen.
  const samples = [];
  const watchStart = Date.now();
  while (Date.now() - watchStart < SECONDS * 1000) {
    const s = await snapshot();
    samples.push(s);
    if (s.text && samples.filter((x) => x.text).length % 20 === 1) {
      await page.screenshot({ path: join(OUT, `t${Math.round(s.t)}.png`) });
    }
    await page.waitForTimeout(500);
  }
  const shown = samples.filter((s) => s.text);
  const last = samples.at(-1);
  check('subtitles visible while playing', shown.length > samples.length * 0.3, `${shown.length}/${samples.length} samples had text`);
  if (LIVE) {
    check('live: new subtitles keep coming', Number(last.data.cues) > Number(ready.data.cues), `cues ${ready.data.cues} → ${last.data.cues} over ${SECONDS} s`);
    const yt = samples.filter((s) => s.data?.youtubeCaptions === 'true').length;
    if (yt) console.log(`  YouTube's own captions were on screen in ${yt} samples (Pace text hidden then)`);
  }
  console.log(`  model=${MODEL} subtitle lag behind speech: median ${last.data.lagMedian} s, max ${last.data.lagMax} s`);
  console.log(`  enqueued=${last.data.enqueued} chunks=${last.data.chunks} dropped=${last.data.dropped} inference=${last.data.inferenceMs} ms, phrase→cue latency=${last.data.latencyMs} ms`);
  console.log('  phrase log:\n   ' + (last.data.log ?? '').split('\n').join('\n   '));

  // 3. Transcript: every distinct line seen, with video time.
  const lines = [];
  for (const s of shown) if (lines.at(-1)?.text !== s.text) lines.push({ t: +s.t.toFixed(1), text: s.text });
  writeFileSync(join(OUT, 'transcript.json'), JSON.stringify(lines, null, 1));
  console.log('  transcript (first lines):');
  for (const l of lines.slice(0, 12)) console.log(`   ${l.t.toFixed(1).padStart(6)}  ${l.text}`);

  // 4. Seek back: stored cues come back in sync, without new transcription.
  const before = await snapshot();
  const target = lines.length > 1 ? lines[1].t : Math.max(START, before.t - 20); // a moment we have subtitles for
  const chunksBefore = Number(before.data.chunks);
  // seekTo() takes the player's own clock, which on live streams differs from video.currentTime: seek by offset.
  await page.evaluate((t) => {
    const p = document.querySelector('#movie_player');
    p?.seekTo?.(p.getCurrentTime() - (p.querySelector('video').currentTime - t), true);
  }, target);
  await waitPlaying(); // a seek can start a mid-roll ad
  await page.waitForTimeout(1500);
  const landed = (await snapshot()).t;
  const rewound = Math.abs(landed - target) < 6;
  const afterSeek = [];
  for (let i = 0; i < 8; i++) {
    afterSeek.push(await snapshot());
    await page.waitForTimeout(500);
  }
  const replayed = afterSeek.filter((s) => s.text);
  const chunksAfter = Number(afterSeek.at(-1).data.chunks);
  if (LIVE && !rewound) {
    skip('seek back shows stored subtitles', `stream did not rewind (asked ${target.toFixed(0)} s, at ${landed.toFixed(0)} s): rewind (DVR) is probably off`);
  } else {
    check('seek back shows stored subtitles', replayed.length > 0, `${replayed.length}/8 samples had text after seeking to ${target.toFixed(0)} s`);
    check('seek back does not re-transcribe heard audio', chunksAfter - chunksBefore <= 1, `${chunksAfter - chunksBefore} new chunk(s)`);
  }

  // 5. Pause while a line is on screen: nothing new is captured, and that line stays.
  for (let i = 0; i < 40 && !(await snapshot()).text; i++) await page.waitForTimeout(250);
  await page.evaluate(() => document.querySelector('#movie_player video')?.pause());
  await page.waitForTimeout(1500);
  const pausedA = await snapshot();
  await page.waitForTimeout(5000);
  const pausedB = await snapshot();
  check('paused: no new chunks', pausedA.data.chunks === pausedB.data.chunks, `${pausedA.data.chunks} → ${pausedB.data.chunks}`);
  check('paused: the line on screen stays', !!pausedA.text && pausedA.text === pausedB.text, `"${pausedA.text ?? ''}" → "${pausedB.text ?? ''}"`);

  // 6. Faster playback (1.5×): subtitles keep coming, mapped to video time.
  if (LIVE) {
    skip('1.5× playback: new subtitles keep coming', 'live stream: Pace keeps live at 1×');
  } else {
    await page.evaluate(() => {
      const p = document.querySelector('#movie_player');
      p?.seekTo?.(p.getCurrentTime() + 25, true); // fresh audio
      p?.setPlaybackRate?.(1.5);
      p?.querySelector('video')?.play();
    });
    await waitPlaying();
    const fastStart = Number((await snapshot()).data.cues);
    await page.waitForTimeout(20_000);
    const fast = await snapshot();
    check('1.5× playback: new subtitles keep coming', Number(fast.data.cues) > fastStart, `cues ${fastStart} → ${fast.data.cues}, rate=${fast.rate}`);
    await page.screenshot({ path: join(OUT, 'fast.png') });
  }
} catch (err) {
  check('run finished', false, String(err));
  await page.screenshot({ path: join(OUT, 'error.png') }).catch(() => undefined);
} finally {
  await ctx.close();
}

const failed = results.filter((r) => r.ok === false).length;
const skipped = results.filter((r) => r.ok === null).length;
console.log(`\n${results.length - failed - skipped}/${results.length} passed${skipped ? `, ${skipped} skipped` : ''}`);
process.exit(failed ? 1 : 0);
