import { ASR_RATE, rms } from './audio';

/** A phrase of captured audio, ready for speech recognition. */
export interface Chunk {
  /** 16 kHz mono samples. */
  audio: Float32Array;
  /** Video time (seconds) of the first sample. */
  mediaStart: number;
  /** Playback rate while it was captured: 1 s of audio covers `rate` seconds of video. */
  rate: number;
}

export interface SegmenterOptions {
  /** Do not cut a phrase shorter than this (seconds of audio). Short clips give Whisper too little context. */
  minSec: number;
  /** Always cut by this length, at the quietest point. Bounds the subtitle delay. */
  maxSec: number;
  /** A pause at least this long ends a phrase. */
  pauseSec: number;
  /** A chunk quieter than this overall is silence: skipped, so Whisper does not invent text. */
  silenceRms: number;
  /** Shorter chunks (left over at a seek or pause) are skipped: Whisper tends to invent text for them. */
  minChunkSec: number;
  /** Video time may drift this far from the audio clock before we treat it as a seek. */
  jumpToleranceSec: number;
}

export const DEFAULT_SEGMENTER: SegmenterOptions = {
  minSec: 1.5,
  maxSec: 6,
  pauseSec: 0.3,
  silenceRms: 0.004,
  minChunkSec: 1,
  jumpToleranceSec: 0.5,
};

const FRAME_SEC = 0.05;

/**
 * Cuts the live audio stream into phrases at speech pauses, and stamps each
 * phrase with the video time it belongs to. Seeks, rate changes and pauses
 * end the current phrase, so a phrase never spans a jump in the video.
 */
export class PhraseSegmenter {
  private buf = new Float32Array(ASR_RATE * 30);
  private len = 0;
  private mediaStart = 0;
  private rate = 1;

  constructor(private readonly opts: SegmenterOptions = DEFAULT_SEGMENTER) {}

  /**
   * Adds a block of 16 kHz audio. `mediaEnd` is the video time when the block
   * was captured (its last sample), `rate` the playback rate.
   */
  push(block: Float32Array, mediaEnd: number, rate: number): Chunk[] {
    const out: Chunk[] = [];
    const blockStart = mediaEnd - (block.length / ASR_RATE) * rate;
    if (this.len > 0) {
      const expected = this.mediaStart + (this.len / ASR_RATE) * this.rate;
      if (rate !== this.rate || Math.abs(blockStart - expected) > this.opts.jumpToleranceSec) {
        out.push(...this.flush());
      }
    }
    if (this.len === 0) {
      this.mediaStart = blockStart;
      this.rate = rate;
    }
    this.append(block);

    const sec = this.len / ASR_RATE;
    if (sec >= this.opts.minSec && this.endsWithPause()) {
      out.push(...this.take(this.len));
    } else if (sec >= this.opts.maxSec) {
      out.push(...this.take(this.quietestCut()));
    }
    return out;
  }

  /**
   * The phrase still being spoken, for an early (interim) transcription.
   * null when it is shorter than `minSec` seconds.
   */
  peek(minSec = 1): Chunk | null {
    if (this.len < minSec * ASR_RATE) return null;
    return { audio: this.buf.slice(0, this.len), mediaStart: this.mediaStart, rate: this.rate };
  }

  /** Video time where the open phrase starts; null when none is open. */
  get openStart(): number | null {
    return this.len > 0 ? this.mediaStart : null;
  }

  /** Ends the current phrase (pause, seek, video change). */
  flush(): Chunk[] {
    return this.len > 0 ? this.take(this.len) : [];
  }

  private append(block: Float32Array): void {
    if (this.len + block.length > this.buf.length) {
      const bigger = new Float32Array((this.len + block.length) * 2);
      bigger.set(this.buf.subarray(0, this.len));
      this.buf = bigger;
    }
    this.buf.set(block, this.len);
    this.len += block.length;
  }

  private quietThreshold(): number {
    return Math.max(this.opts.silenceRms * 1.5, 0.3 * rms(this.buf, 0, this.len));
  }

  private endsWithPause(): boolean {
    const n = Math.round(this.opts.pauseSec * ASR_RATE);
    if (this.len < n * 2) return false;
    const frame = Math.round(FRAME_SEC * ASR_RATE);
    const limit = this.quietThreshold();
    for (let end = this.len; end > this.len - n; end -= frame) {
      if (rms(this.buf, Math.max(0, end - frame), end) >= limit) return false;
    }
    return true;
  }

  /** Index of the quietest frame between minSec and the end. */
  private quietestCut(): number {
    const frame = Math.round(FRAME_SEC * ASR_RATE);
    let best = this.len;
    let bestRms = Infinity;
    for (let start = Math.round(this.opts.minSec * ASR_RATE); start + frame <= this.len; start += frame) {
      const r = rms(this.buf, start, start + frame);
      if (r < bestRms) {
        bestRms = r;
        best = start + (frame >> 1);
      }
    }
    return best;
  }

  /** Removes the first `n` samples; returns them as a chunk unless they are silence. */
  private take(n: number): Chunk[] {
    const audio = this.buf.slice(0, n);
    const chunk: Chunk = { audio, mediaStart: this.mediaStart, rate: this.rate };
    this.buf.copyWithin(0, n, this.len);
    this.len -= n;
    this.mediaStart += (n / ASR_RATE) * this.rate;
    const tooShort = n < this.opts.minChunkSec * ASR_RATE;
    return tooShort || rms(audio) < this.opts.silenceRms ? [] : [chunk];
  }
}
