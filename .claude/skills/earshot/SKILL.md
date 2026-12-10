---
name: earshot
description: Make sound effects (whooshes, hits, risers, UI clicks, pops, typing, logo stings) offline from a design id or a request in words with the Earshot CLI, and place them on a video timeline. Use for product videos, launch films, UI sounds or any task that needs SFX without stock libraries or paid services.
---

# Earshot: offline sound effects

Earshot (https://github.com/Leonxlnx/earshot) makes sound effects in code: no network, no account, no model needed to
make sounds. Code is MIT. Its "learned" sounds come from models built from CC0 (public domain) recordings. No audio
ships with it, and the credits are in `site-packages/earshot/data/*/CREDITS.md`. Output is free for commercial use.

## Install (already done on this Mac)

```bash
python3 -m venv ~/.local/share/earshot/venv
~/.local/share/earshot/venv/bin/pip install "git+https://github.com/Leonxlnx/earshot"
~/.local/share/earshot/venv/bin/earshot doctor     # problems: [] means ready
```

- Installed: v1.0.0, commit 7a7f7c5, Python 3.13 venv at `~/.local/share/earshot/venv`.
- Dependencies: numpy, scipy, soundfile, soxr, numba. The same venv works for mixing scripts.
- Not installed: the `listen` extra (torch, transformers, librosa, plus about 2 GB of CLAP/AST models). Install it
  only when you need `describe`, `match`, `rank`, `timeline`, `critique` or `make --listen`. Ask the user first: it is
  a large download.

`E=~/.local/share/earshot/venv/bin/earshot` below.

## Commands

| Task | Command |
|---|---|
| Search the catalogue (923 designs) | `$E sounds --search whoosh` |
| Make one design | `$E make --sound pro_impact/deep -o hit.wav --seed 1` |
| Make from words | `$E make "a soft success sound for a finance app" -o ok.wav` |
| Several takes | `$E make --sound pro_click/mouse --n 4 -o click.wav` |
| Tonal sound in a key | `$E make --sound logo/bloom --pitch C4 -o bloom.wav` |
| Length of a whoosh, pad, figure | `--dur 0.8` (a single struck hit ignores it) |
| Shape | `--bright --hard --ring --size --space --width --energy --motion` (each -1..1) |
| Whole set (ui, game, arcade, film) | `$E make --set film --format wav -o sfx/` |
| Set from a spec file | `$E make --spec sounds.json -o sfx/` |
| Recipe from catalogue parts | `$E recipe --example`, then `$E make --recipe r.json -o x.wav` |

Output: 48 kHz, stereo, 24-bit WAV (the extension picks the format: wav, flac, ogg, mp3, m4a, webm). The CLI prints
the duration, **the time of the peak**, loudness and pitch, for example
`pro_impact/deep (1.30 s, peak at 0.13 s, -14 LUFS, clean)`. One render takes about 2-3 s.

## Design ids that work well in product videos

- Hits and drops: `pro_impact/deep|swell|short`, `cut_hit/sub`, `slam/title`, `pro_sub_drop/*`, `braam/hit` (epic).
- Risers into a cut: `riser/air|build|shepard`, `pro_riser/roll|chop`, `rise/reverse`, `pro_whoosh_big/reverse`.
- Whooshes: `whoosh/soft|fast|deep`, `swoosh/in|out`, `pro_whoosh_big/swell`.
- UI: `pro_click/mouse|tink`, `click/cursor`, `pro_tap/knock|soft`, `pro_pop/double|bloop`, `pro_pop_in/round|deep`,
  `pro_hover_tick/ping`, `pro_typing_run/tick`, `pro_typing_key/soft`, `pro_zip/up|down_warm`.
- Confirm and chime: `success/rise`, `coin/bright`, `notify/single`.
- Logo: `logo/bloom` (rolled major chord, takes `--pitch`), `logo_sting/*`, `pro_logo_sting/*`, `logo/bag`.
- Time: `clock/tick`.

## Placing sounds on a timeline

Line up the right point of each sound with the frame, not its start:
- hits and impacts: align the **peak** (argmax of |x|) with the visual hit;
- risers and reverse whooshes: align the **end** with the cut;
- clicks, pops, ticks: align the start (their peak is within 10-20 ms).

Reference implementation: `video/launch/audio/build_audio.py` (`hit(t, sound, gain, anchor="peak"|"end"|"start")`).
It caches renders in `sfx/`, mixes with numpy, ducks music under narration and normalizes the master with a two-pass
ffmpeg `loudnorm` (-14 LUFS, -1.5 dBTP target so the AAC encode stays under -1 dBTP).

## Limitations

- A single struck sound rings as long as it rings: `--dur` does not change it.
- `--pitch` applies to tonal designs only (figures, notes, logo chords).
- The listening commands do nothing useful without the `listen` extra. Judge by ear, or check levels with
  `ffmpeg -i mix.wav -af ebur128=peak=true -f null -`.
- Designs differ in loudness (-14 to -24 LUFS). Set the gain per sound in the mix.
- No music generation beyond short loops and figures. Write a score in code, or use a licensed track.
