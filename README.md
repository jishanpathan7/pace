# Pace — auto speed for YouTube

Browser extension (Chrome, Brave, Edge, Arc, Opera). Plays YouTube videos at your preferred speed without opening the settings menu each time.

**[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/pace-%E2%80%94-auto-speed-for-you/pdmhddfommjhfheimdoppjjlniliocdj)** (free; works in every Chromium browser above).

- **Modes:** Auto (set speed on start), Suggest (speed buttons on the player), Off.
- **Rules (first match wins):** your channel speed → live 1× → Shorts 1× → music 1× (category Music or an "Artist - Topic" channel) → clips under N minutes 1× (default 3) → your speed for that category → your default. Then a cap (default 1.25×) for videos in a language you don't speak; spoken language comes from the audio track you hear (YouTube can play an auto-dub instead of the original) or else YouTube's auto-captions, your languages from the browser plus any you add ("I understand Hindi").
- **Speed pill in YouTube's control bar:** always shows the speed. Click for the next preset, scroll to fine-tune (0.05), double-click for 1×, arrow keys when focused.
- **Real time left:** "12:27 left · ends 9:58 PM" next to YouTube's time. Hidden when the player is too small for it (Pace measures; it never squeezes YouTube's own controls).
- **Smart remember:** pick the same speed by hand on two videos of a channel and Pace offers to keep it for that channel. ✕ means never ask again for that channel.
- **Respects you:** a manual change (YouTube menu, `<` / `>`) holds for the rest of that video.
- **Ads untouched.** Speeds up to 3× (YouTube's own menu stops at 2×).
- **Popup:** "Now playing" card first (what Pace knows: category, length, language; why it chose this speed; "Always this speed for this channel / for <Category> videos"), time saved this week as bars, settings folded below.
- **Toolbar badge** shows the speed on YouTube tabs (empty at 1×).
- **Subtitles (beta, off by default):** English subtitles for videos without captions, live streams included. Whisper runs on the device (WebGPU, or WebAssembly on the CPU) in an offscreen document; speech in other languages is translated to English. Turn on in the popup under Subtitles; the first time downloads the model (about 200 MB) from Hugging Face. Three looks, size, background and height in the popup; drag the text on the video to move it.
- **Welcome page** on install: pick your speed and mode in two clicks.
- Permissions: `storage`, `offscreen` (speech model, only while subtitles are on) and `youtube.com`. No analytics. The only network request is the optional speech model download.

## Load it

```bash
pnpm install
pnpm build
```

Open `chrome://extensions` (or `brave://extensions`), turn on Developer mode, click **Load unpacked**, select `.output/chrome-mv3`.

Development with hot reload: `pnpm dev`.

## Checks

```bash
pnpm typecheck
pnpm test        # unit tests (rules, settings, stats, page controller)
pnpm build && pnpm test:e2e   # live YouTube in Playwright Chromium; needs network
pnpm test:e2e:brave           # smoke test in installed Brave (macOS path)
node e2e/subtitles.mjs <videoId> --seconds 10   # subtitles: off by default, then sync, seek, pause, speed
node e2e/subtitles-ui.mjs <videoId>             # subtitles overlay: placement, sizes, settings, drag
```

Subtitle e2e runs need a video without captions and download the model on the first run (set `E2E_PROFILE` to a folder to keep it). YouTube stops headless playback after about 90 s and may show a captcha after many runs, so keep runs short and few.

Both e2e scripts write temp profiles and screenshots to `$E2E_TMP` (default: OS temp dir).

## How it works

- `entrypoints/youtube.content.ts` runs in the page's JS world (MAIN). It calls YouTube's player API (`setPlaybackRate`, `getPlayerResponse`) so YouTube's speed menu stays in sync.
- `entrypoints/bridge.content.ts` runs in the isolated world. It owns storage and popup messaging and relays settings to the page script through `postMessage`.
- `entrypoints/background.ts` sets the toolbar badge, opens the welcome page on install, and is the only writer of time-saved stats (so parallel tabs never lose seconds).
- `lib/rules.ts` is the speed decision as one pure function; `lib/language.ts` reads your languages.
- `lib/controller.ts` holds the logic: detect the new video, apply rules, skip ads, detect manual changes, track time saved. DOM access is injected, so it is unit-tested. If YouTube's player API is missing it falls back to the `<video>` element and the URL.
- `lib/player-chrome.ts` adds the pill and the time-left label to YouTube's control bar. If YouTube moves its controls, they are simply not shown.
- The popup accepts `popup.html?tab=<id>` so the e2e test can open it as a page and point it at the YouTube tab.

## Publishing (Chrome Web Store)

One listing covers Chrome, Brave, Edge, Opera, Vivaldi and Arc (all install from the Chrome Web Store).

```bash
pnpm build && node scripts/store-assets.mjs   # store/ images (needs network)
pnpm zip                                      # .output/pace-<version>-chrome.zip
```

- Listing text, permission justifications and privacy answers: [`store/listing.md`](store/listing.md).
- Privacy policy: [`PRIVACY.md`](PRIVACY.md). The store needs it at a public URL.
- Bump `version` in `package.json` for every upload; the store rejects a version it has seen.

## License

All rights reserved. The source is public for viewing only; see [`LICENSE`](LICENSE).
