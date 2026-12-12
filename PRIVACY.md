# Pace — Privacy Policy

Effective: 12 December 2026

Pace is a browser extension that sets the playback speed of YouTube videos and, if you turn them on, shows English subtitles for videos that have no captions. It does not collect, sell or share any personal data.

## What Pace reads

On `www.youtube.com` pages only, Pace reads information about the video that is playing: video ID, channel ID and name, category, length, whether it is live or a Short, which captions the video has, and the spoken language of the audio track you hear, as YouTube reports it (or its auto-captions). Pace uses this only on your device, to choose a speed. It also reads your browser's language list to know which languages you speak.

**Subtitles (off until you turn them on).** When you turn on subtitles in the Pace popup, Pace also reads the audio of the YouTube video playing in the tab, and only for videos that have no captions. A speech model that runs on your device turns the audio into English text. The audio and the text never leave your device and are not saved: the text is kept in memory while the tab is open (at most the last 30 minutes of a video) and is gone when you close the tab.

## What Pace stores

- **Settings** (default speed, mode, rules, your channel and category speeds, extra languages) are kept in your browser's extension storage (`chrome.storage.sync`). If you have turned on browser sync, your browser syncs them to your own browser account, as it does for other extension settings. Pace has no access to that account.
- **Time saved** (seconds per day) and a short list of recent manual speed changes per channel (used to offer "Always this speed for this channel") are kept only on your device (`chrome.storage.local`).
- **Subtitle settings** (on or off, look, size, background, height) are kept only on your device (`chrome.storage.local`).
- **The speech model** (if you turned on subtitles) is kept in the extension's browser cache on your device, so it is downloaded only once.

You can remove all of it at any time by removing the extension.

## Network requests

Pace has no server and sends nothing about you or your videos anywhere.

There is one download, and only if you turn on subtitles: the speech model's files (about 200 MB, the open-source Whisper model) come once from Hugging Face (`huggingface.co` and its download servers), a public model host. The request asks for the model files only. It contains no information about you, your videos or your settings. As with any download, Hugging Face's servers see your IP address; Hugging Face's own privacy policy applies to that. The model files are data (numbers) used by the code inside the extension; no code is downloaded.

## What Pace does not do

- No analytics, tracking, advertising or remote code.
- No access to other websites, your browsing history, your YouTube account or your watch history.
- No recording: video audio is turned into subtitles on your device and is never stored or sent.
- Data is never sold, transferred to third parties, or used for anything other than setting video speed and showing subtitles.

## Changes

If this policy changes, the new version will be published with the extension update and the effective date above will change.

## Contact

Questions: open an issue at https://github.com/jishanpathan7/pace/issues or use the support contact on the extension's Chrome Web Store page.
