import {
  env,
  pipeline,
  Tensor,
  type AutomaticSpeechRecognitionPipeline,
  type ProgressInfo,
} from '@huggingface/transformers';
import ortMjs from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import { browser } from 'wxt/browser';
import { decodePcm16, ASR_RATE } from '@/lib/subtitles/audio';
import type { Segment } from '@/lib/subtitles/cues';
import { isSpeechModel, type OffscreenRequest, type SpeechModel, type SubsProgress, type SubsResponse } from '@/lib/subtitles/messages';

/*
 * Offscreen document: the one place the speech model lives, shared by all
 * YouTube tabs. Whisper runs on the GPU (WebGPU) or the CPU (WASM), fully on
 * this device. Only the model weights are downloaded (once, then cached);
 * all code, including the ONNX runtime, ships inside the extension.
 */

/** Apache-2.0 ONNX conversions of OpenAI Whisper (MIT weights): commercial use allowed. */
const MODELS: Record<SpeechModel, string> = {
  base: 'onnx-community/whisper-base',
  small: 'onnx-community/whisper-small',
};

env.allowLocalModels = false;
// The runtime's WASM files come from the package, never from a CDN (no remote code).
env.useWasmCache = false;
const wasm = env.backends.onnx.wasm;
// Vite bundles both files with the extension (same version transformers.js uses).
if (wasm) wasm.wasmPaths = { mjs: ortMjs, wasm: ortWasm };

/** The part of WebGPU we use (TypeScript's DOM types do not include it). */
type Gpu = { requestAdapter(): Promise<{ features: ReadonlySet<string> } | null> };

let device = 'wasm';
/** One model in memory at a time (GPU memory is limited). */
let loaded: { model: SpeechModel; asr: Promise<AutomaticSpeechRecognitionPipeline> } | null = null;
const files = new Map<string, { loaded: number; total: number }>();
/** Files are discovered one by one, so the raw fraction can drop; show the highest seen. */
let shownFraction = 0;

function progress(p: SubsProgress): void {
  browser.runtime.sendMessage(p).catch(() => undefined);
}

function onProgress(info: ProgressInfo): void {
  if (info.status !== 'progress') return;
  files.set(info.file, { loaded: info.loaded, total: info.total });
  let loaded = 0;
  let total = 0;
  for (const f of files.values()) {
    loaded += f.loaded;
    total += f.total;
  }
  if (total) shownFraction = Math.max(shownFraction, Math.min(0.99, loaded / total));
  progress({ type: 'subs:progress', status: 'loading', fraction: total ? shownFraction : null });
}

function load(model: SpeechModel): Promise<AutomaticSpeechRecognitionPipeline> {
  if (loaded?.model === model) return loaded.asr;
  const previous = loaded?.asr;
  files.clear();
  shownFraction = 0;
  const asr = (async () => {
    await previous?.then((p) => p.dispose()).catch(() => undefined);
    const gpu = (navigator as Navigator & { gpu?: Gpu }).gpu;
    const adapter = await gpu?.requestAdapter().catch(() => null);
    device = adapter ? 'webgpu' : 'wasm';
    const f16 = adapter?.features.has('shader-f16') ?? false;
    const dtype =
      device === 'webgpu'
        ? { encoder_model: f16 ? 'fp16' : 'fp32', decoder_model_merged: 'q4' }
        : { encoder_model: 'q8', decoder_model_merged: 'q8' };
    const p = (await pipeline('automatic-speech-recognition', MODELS[model], {
      device: device as 'webgpu' | 'wasm',
      dtype: dtype as Record<string, 'fp16' | 'fp32' | 'q4' | 'q8'>,
      progress_callback: onProgress,
    })) as AutomaticSpeechRecognitionPipeline;
    progress({ type: 'subs:progress', status: 'ready', fraction: 1 });
    return p;
  })().catch((err) => {
    if (loaded?.asr === asr) loaded = null;
    progress({ type: 'subs:progress', status: 'error', fraction: null });
    throw err;
  });
  loaded = { model, asr };
  return asr;
}

/** Whisper's language token for this audio: one decoder step after <|startoftranscript|>. */
async function detectLanguage(p: AutomaticSpeechRecognitionPipeline, audio: Float32Array): Promise<string> {
  const config = p.model.generation_config as unknown as {
    decoder_start_token_id: number;
    lang_to_id: Record<string, number>;
  };
  const { input_features } = await p.processor(audio);
  const decoder_input_ids = new Tensor('int64', BigInt64Array.from([BigInt(config.decoder_start_token_id)]), [1, 1]);
  const out = (await p.model({ input_features, decoder_input_ids })) as { logits: Tensor };
  const logits = out.logits.data as Float32Array;
  let best = 'en';
  let bestScore = -Infinity;
  for (const [token, id] of Object.entries(config.lang_to_id)) {
    const score = logits[id] ?? -Infinity;
    if (score > bestScore) {
      bestScore = score;
      best = token.slice(2, -2); // "<|hi|>" → "hi"
    }
  }
  return best;
}

interface WhisperChunk {
  timestamp: [number, number | null];
  text: string;
}

async function transcribe(model: SpeechModel, audioB64: string, given: string | null): Promise<SubsResponse> {
  const p = await load(model);
  const audio = decodePcm16(audioB64);
  const t0 = performance.now();
  const language = given ?? (await detectLanguage(p, audio));
  const result = (await p(audio, {
    language,
    // Whisper translates any of its languages straight into English.
    task: language === 'en' ? 'transcribe' : 'translate',
    return_timestamps: true,
    // Stops decoding loops ("the mother of the mother of…"), which also cost seconds of GPU time.
    no_repeat_ngram_size: 4,
  } as Record<string, unknown>)) as { text: string; chunks?: WhisperChunk[] };
  const duration = audio.length / ASR_RATE;
  const segments: Segment[] = (result.chunks ?? [{ timestamp: [0, duration], text: result.text }]).map((c) => ({
    start: c.timestamp[0],
    end: c.timestamp[1],
    text: c.text,
  }));
  return { ok: true, segments, language, ms: Math.round(performance.now() - t0), device };
}

// One job at a time: the GPU is shared, and order keeps subtitles in sequence.
let queue: Promise<unknown> = Promise.resolve();

browser.runtime.onMessage.addListener((message: OffscreenRequest, _sender, sendResponse) => {
  if (message?.target !== 'offscreen') return false;
  const job = async (): Promise<SubsResponse> => {
    try {
      const model = isSpeechModel(message.model) ? message.model : 'base';
      if (message.type === 'subs:warmup') {
        await load(model);
        return { ok: true, ready: true, device };
      }
      return await transcribe(model, message.audio, message.language);
    } catch (err) {
      return { ok: false, error: String((err as Error)?.message ?? err) };
    }
  };
  const run = queue.then(job);
  queue = run.catch(() => undefined);
  run.then(sendResponse);
  return true;
});
