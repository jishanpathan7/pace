import type { Segment } from './cues';

/*
 * Subtitles messaging (runtime messages, JSON only):
 *   content script → background: SubsRequest
 *   background → offscreen document: OffscreenRequest (adds target)
 *   offscreen → background → tabs: SubsProgress
 */

/** Whisper size. base ≈ 150–200 MB download, small ≈ 300–550 MB; small translates better. */
export type SpeechModel = 'base' | 'small';
export const isSpeechModel = (v: unknown): v is SpeechModel => v === 'base' || v === 'small';

export type SubsRequest =
  /** Load the speech model now, so the first phrase does not wait for it. */
  | { type: 'subs:warmup'; model: SpeechModel }
  /** 16 kHz PCM16 as base64. `language` null = detect it from this audio. */
  | { type: 'subs:transcribe'; model: SpeechModel; audio: string; language: string | null };

export type OffscreenRequest = SubsRequest & { target: 'offscreen' };

export type SubsResponse =
  | {
      ok: true;
      segments: Segment[];
      /** Spoken language (ISO 639-1), detected or as given. */
      language: string;
      /** Inference time in ms. */
      ms: number;
      device: string;
    }
  | { ok: true; ready: true; device: string }
  | { ok: false; error: string };

export interface SubsProgress {
  type: 'subs:progress';
  /** 0–1 across all model files, or null when unknown. */
  fraction: number | null;
  status: 'loading' | 'ready' | 'error';
}

export const isSubsRequest = (m: unknown): m is SubsRequest =>
  typeof m === 'object' && m !== null && ((m as SubsRequest).type === 'subs:warmup' || (m as SubsRequest).type === 'subs:transcribe');
