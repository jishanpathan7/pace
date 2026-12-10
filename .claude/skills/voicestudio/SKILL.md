---
name: voicestudio
description: Generate narration and voice-overs locally with VoiceStudio's OpenAI-compatible API (Kokoro-82M through MLX-Audio on Apple Silicon), with a license check for commercial use. Use for launch-film narration, product-demo voice-overs, or any text-to-speech task that must run offline, free and commercially cleared.
---

# VoiceStudio: local narration

VoiceStudio (https://github.com/debpalash/VoiceStudio) is a desktop app with a local backend for text-to-speech,
speech-to-text, voice cloning and dubbing. It runs fully on this Mac: no account, no cloud, no fees.

## Install and start (already done on this Mac)

- App: `~/Applications/VoiceStudio.app` (v0.5.8, notarized DMG from the GitHub releases page).
- First launch installs a Python runtime (about 0.7 GB, torch included) into
  `~/Library/Application Support/VoiceStudio/runtime`.
- Backend: `http://localhost:3900`. It runs only while the app is open. Check it with
  `curl -s localhost:3900/health` → `{"status":"ok","engine":"mlx-audio",...}`. The `engine` field is the
  **active** TTS engine.
- First run asks for analytics consent. That choice belongs to the user: never answer it for them.
- On first run the app also downloads its default model, OmniVoice (3.3 GB, non-commercial). This film does not
  use it (see License policy).

## Before the first request: select the engine (important)

The backend loads models on a **single-worker GPU pool** and queues requests behind it (up to 1200 s for a
model load plus 1800 s in the queue). If the active engine is one whose model is missing or still downloading,
the first request starts a load that blocks every later request, even ones that name another `model`. In the
Pace run this held the queue for about 25 minutes, until the load gave up. So:

```bash
curl -s localhost:3900/engines/tts | python3 -c "import json,sys;d=json.load(sys.stdin);print(d['active'],d['active_model'])"
curl -s -X POST localhost:3900/engines/select -H 'content-type: application/json' \
  -d '{"family":"tts","backend_id":"mlx-audio","model_id":"mlx-community/Kokoro-82M-bf16"}'
curl -s -X POST localhost:3900/engines/mlx-audio/selftest     # {"ok":true,"message":"synthesized"} in ~8 s
```

- Send one request first and wait for it. Don't fire a loop of short-timeout retries: a client timeout does not
  cancel the server job, so retries only lengthen the queue.
- Once warm, Kokoro takes about 0.6 s per line (15 lines in 8.7 s).

## License policy (check before every new model or voice)

The brief allows only free models and voices that permit commercial promotional use. Cloning only with the speaker's
documented consent.

`GET /models` returns `license_info` for each model: `license`, `license_category`, `commercial_inference`,
`review_status`. Use a model only when the category is `commercial`/permissive **and** the upstream card agrees.

| Model | Engine | Size | License | Use? |
|---|---|---|---|---|
| `mlx-community/Kokoro-82M-bf16` | `mlx-audio` | 0.39 GB with voice packs | Apache-2.0 | **Yes**: default for narration |
| `k2-fsa/OmniVoice` | `omnivoice` | 3.3 GB | CC-BY-NC weights | No: non-commercial |
| OuteTTS | | | CC-BY-NC-SA | No |
| `audio-cpp/audio.cpp-gguf` (Breeze-TTS-2) | `audiocpp` | 5 GB | research / non-commercial | No |
| Gallery voices (voicestudio.sh/voices) | | | no license stated per voice | No, until a voice states its rights |

Kokoro's stock voices (`af_heart`, `af_bella`, `am_michael`, `bf_emma`, ...) are part of the Apache-2.0 model
release, so they need no cloning consent. Voice cloning needs a reference clip **and** written consent from that
speaker. Never clone a voice the user cannot prove they may use.

Before any download, tell the user the model, its size and its license. Downloads go through the app:

```bash
curl -s -X POST localhost:3900/models/install -H 'content-type: application/json' \
  -d '{"repo_id":"mlx-community/Kokoro-82M-bf16"}'
curl -s localhost:3900/models/install/status      # jobs[]: state, bytes_done, total_bytes
```

## Generate speech

OpenAI-compatible endpoint. `model` takes a VoiceStudio engine id, `voice` a stock voice or a profile:

```bash
curl -s localhost:3900/v1/audio/speech -H 'content-type: application/json' \
  -d '{"model":"mlx-audio","input":"Meet Pace.","voice":"af_heart","response_format":"wav","speed":1.0,"language":"en","seed":3}' \
  -o meet.wav
```

- `response_format`: `wav`, `mp3`, `flac`, `opus`, `pcm` (raw 24 kHz 16-bit mono).
- Extras: `seed` (repeatable takes), `speed` (0.25-4), `duration` (aim for N seconds), `instructions`
  (engines that take style prompts; Kokoro ignores it).
- Other endpoints: `GET /v1/audio/voices`, `GET /engines/tts` (which engines are available),
  `POST /engines/select {"family":"tts","backend_id":"mlx-audio","model_id":...}`, `POST /v1/audio/transcriptions`
  (speech-to-text, for checking timing), `GET /openapi.json` (full API), MCP at `/mcp`.

Reference script: `video/launch/audio/make_vo.py`. It reads `cues.json`, writes one trimmed 48 kHz clip per line to
`vo/<id>.wav` plus `vo/durations.json`, and warns when a clip runs into the next cue. Re-take single lines with
`--only v4,v9a --seed 5`.

## Tips for narration

- Write numbers the way they should sound: "one-x", "one-point-five", "two-x".
- One clip per line or per short phrase. Then the mix can place every phrase on its exact frame.
- Kokoro `af_heart` at speed 1.0 reads about 3.2 words a second (11 words in 3.4 s). Leave 0.1 s of air before
  the next cue. A line that must fit a tight slot can carry its own `"speed"` in `cues.json` (the Pace ritual
  words use 1.35).
- Output is 24 kHz mono, 16-bit. The script resamples to 48 kHz for the mix.
- Every output carries an invisible AudioSeal watermark (machine-readable "synthetic speech" mark, EU AI Act
  Art. 50). It is inaudible. Leave it on.
- Checking words by speech-to-text (`/v1/audio/transcriptions`) needs the Whisper large-v3 MLX model (3 GB, ask
  first). Otherwise, listen.
- Trim silence at both ends. Peak-normalize each clip, then set the narration level in the mix.

## Limitations

- The backend runs only while the desktop app is open. It is not a headless service.
- Engine availability changes with installed sidecars: check `GET /engines/tts` first.
- Kokoro has no style or emotion control. Pick the voice and phrasing instead; `seed` changes the take slightly.
- macOS on Apple Silicon (MPS/MLX) here. Other platforms use other engines.
- License metadata in `/models` is a draft registry (`readiness: not_verified` on some entries). Confirm on the
  upstream model card before commercial use.
