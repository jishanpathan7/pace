# Chrome Web Store listing — copy and paste

Upload: `.output/pace-<version>-chrome.zip` (from `pnpm zip`). Version 0.4.0 adds subtitles (beta, off by default).

## Store listing tab

**Name** (from the manifest): Pace — auto speed for YouTube

**Summary** (from the manifest, 125/132 chars):
Plays every YouTube video at your speed. Music, Shorts, live and short clips stay at 1×. Speeds per channel and per category.

**Category:** Productivity → Tools

**Language:** English

**Description:**

```
Stop opening YouTube's speed menu on every video. Pace plays each video at the speed you like, the moment it starts.

SMART BY DEFAULT
• Music, Shorts, live streams and clips under 3 minutes stay at 1×
• Videos in a language you don't speak play slower (1.25× at most). One click on "I understand…" lifts it
• Your own change always wins: use YouTube's menu or the < > keys and Pace keeps your choice for that video
• Ads are never sped up

YOUR RULES
• A default speed, from 1× up to 3× (YouTube's own menu stops at 2×)
• Speeds per channel: "Always 1.25× for this channel"
• Speeds per category: for example, Education at 2×, Gaming at 1.25×
• Pick the same speed by hand twice on one channel and Pace offers to remember it

IN THE PLAYER
• A speed button in YouTube's control bar: click for the next speed, scroll to fine-tune in 0.05 steps, double-click for 1×
• "12:27 left · ends 9:58 PM": time left at your speed, next to YouTube's clock
• The toolbar badge shows the current speed

SUBTITLES FOR VIDEOS WITHOUT CAPTIONS (BETA)
• Off until you turn them on in the Pace popup
• English subtitles for videos that have no captions, also for live streams. Speech in other languages is translated to English
• Made on your computer by a speech model. The video's audio never leaves your computer
• The first time, Pace downloads the model (about 200 MB) once
• Pick a look (Pace, Classic, Outline), size, background and height, or drag the subtitles on the video
• They stay in sync when you pause, seek or change speed, and move up when YouTube's controls show

THREE MODES
• Auto: every video starts at your speed
• Suggest: speed buttons appear on the player, you pick
• Off

TIME SAVED
See how much time faster playback saved you this week.

PRIVATE
No account, no analytics, no tracking. Pace only runs on youtube.com and keeps your settings in your browser. Its only download is the optional speech model for subtitles.

Pace is not affiliated with or endorsed by YouTube or Google.
```

**Images** (in `store/`):
- Store icon: `public/icon/128.png`
- Screenshots (1280×800): `store/screenshots/1-player.png`, `2-now-playing.png`, `3-settings.png`, `4-welcome.png` (no subtitles screenshot yet; optional)
- Small promo tile (440×280): `store/promo-440x280.png`
- Marquee promo tile (1400×560, optional): `store/marquee-1400x560.png`
- All are 24-bit PNG without alpha, as the store requires.

**Homepage URL:** https://github.com/jishanpathan7/pace
**Support URL:** https://github.com/jishanpathan7/pace/issues

## Privacy tab

**Single purpose:**
Pace makes YouTube videos easier to watch at the user's pace: it sets each video's playback speed automatically, based on rules the user chooses (default speed, per channel, per category, music, Shorts, live, short clips, language), and, if the user turns them on, shows English subtitles for videos that have no captions.

**Permission justifications:**
- `storage`: Saves the user's speed settings (default speed, channel and category speeds, switches) and the local time-saved counter.
- `offscreen`: Runs the speech model that makes subtitles, in an offscreen document, only after the user turns subtitles on in the popup. The model runs in WebGPU/WebAssembly workers, which need a document; the service worker cannot host them. The document is closed when the user turns subtitles off.
- Host permission `https://www.youtube.com/*`: Pace runs only on YouTube watch and Shorts pages. It reads the playing video's details (channel, category, length, spoken language, which captions exist) and sets the video's playback speed through YouTube's player. It adds a speed button and a time-left label to the player. If the user turns on subtitles, it reads the video's audio for videos without captions and draws the subtitles over the player.

**Remote code:** No, I am not using remote code. (All code is in the package, including the speech runtime, ONNX Runtime WebAssembly. No eval, no external scripts. The CSP adds only `'wasm-unsafe-eval'`, for that bundled WebAssembly. When the user turns on subtitles, Pace downloads the open-source Whisper model's weights from Hugging Face: data files with no code, read by the bundled runtime.)

**Data usage:** tick **Website content** only. The store asks for disclosure even when data is processed only on the device. Pace reads the playing video's details and, if subtitles are on, its audio, on the device only, to set the speed and make subtitles. Nothing is collected, stored off the device or transmitted.

Certify all three:
- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL:** https://github.com/jishanpathan7/pace/blob/main/PRIVACY.md

## Distribution tab

- Visibility: Public
- Regions: All regions
- Pricing: Free
