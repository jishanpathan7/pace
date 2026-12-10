# Chrome Web Store listing — copy and paste

Upload: `.output/pace-<version>-chrome.zip` (from `pnpm zip`).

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

THREE MODES
• Auto: every video starts at your speed
• Suggest: speed buttons appear on the player, you pick
• Off

TIME SAVED
See how much time faster playback saved you this week.

PRIVATE
No account, no analytics, no network requests. Pace only runs on youtube.com and keeps your settings in your browser.

Pace is not affiliated with or endorsed by YouTube or Google.
```

**Images** (in `store/`):
- Store icon: `public/icon/128.png`
- Screenshots (1280×800): `store/screenshots/1-player.png`, `2-now-playing.png`, `3-settings.png`, `4-welcome.png`
- Small promo tile (440×280): `store/promo-440x280.png`
- Marquee promo tile (1400×560, optional): `store/marquee-1400x560.png`
- All are 24-bit PNG without alpha, as the store requires.

**Homepage URL:** https://github.com/jishanpathan7/pace
**Support URL:** https://github.com/jishanpathan7/pace/issues

## Privacy tab

**Single purpose:**
Pace sets the playback speed of YouTube videos automatically, based on rules the user chooses (default speed, per channel, per category, music, Shorts, live, short clips, language).

**Permission justifications:**
- `storage`: Saves the user's speed settings (default speed, channel and category speeds, switches) and the local time-saved counter.
- Host permission `https://www.youtube.com/*`: Pace runs only on YouTube watch and Shorts pages. It reads the playing video's details (channel, category, length, spoken language) and sets the video's playback speed through YouTube's player. It also adds a speed button and a time-left label to the player.

**Remote code:** No, I am not using remote code. (All code is in the package. No eval, no external scripts.)

**Data usage:** tick none of the data types. Pace does not collect or transmit user data; everything stays on the device.

Certify all three:
- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL:** https://github.com/jishanpathan7/pace/blob/main/PRIVACY.md

## Distribution tab

- Visibility: Public
- Regions: All regions
- Pricing: Free
