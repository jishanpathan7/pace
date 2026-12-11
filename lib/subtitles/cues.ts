/** A subtitle line on the video's timeline (seconds of video time). */
export interface Cue {
  start: number;
  end: number;
  text: string;
}

/** A segment as Whisper returns it, in seconds from the start of the chunk's audio. */
export interface Segment {
  start: number;
  end: number | null;
  text: string;
}

/** Two lines of about 42 characters, the usual subtitle limit. */
export const MAX_CUE_CHARS = 84;
const MIN_CUE_SEC = 0.8;

/*
 * Whisper writes these for music, noise or silence. Only whole-segment
 * matches are dropped, so real speech that contains the words stays.
 */
const NON_SPEECH = /^[\s([{*♪♫#-]*(music|applause|laughter|laughs|silence|noise|inaudible|foreign|upbeat music|static|blank_audio)?[\s)\]}*♪♫#.-]*$/i;
const HALLUCINATIONS = [
  /^thanks? (you )?for watching[.!]*$/i,
  /^(please )?subscribe[.!]*$/i, // seen on a live news stream's jingle
  /^subtitles by .*$/i,
  /^(transcribed|translated) by .*$/i,
];

/**
 * Whisper sometimes loops ("is the one who is the one who…"). Real speech
 * rarely repeats most of its word triples, so a low share of distinct
 * triples marks a loop.
 */
export function isRepetitive(text: string): boolean {
  const words = text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
  if (words.length < 12) return false;
  const triples = new Set<string>();
  for (let i = 0; i + 2 < words.length; i++) triples.add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
  return triples.size / (words.length - 2) < 0.4;
}

export function cleanText(text: string): string {
  // A word looped 3+ times in a row ("annual annual annual annual") is a decoding loop, not speech.
  const t = text.replace(/\s+/g, ' ').trim().replace(/\b([\p{L}\p{N}']+)(?:[ ,]+\1\b){2,}/giu, '$1');
  if (NON_SPEECH.test(t)) return '';
  if (HALLUCINATIONS.some((re) => re.test(t))) return '';
  if (isRepetitive(t)) return '';
  return t;
}

/** Splits a long cue into parts of at most `maxChars`, sharing its time by text length. */
export function splitCue(cue: Cue, maxChars = MAX_CUE_CHARS): Cue[] {
  if (cue.text.length <= maxChars) return [cue];
  const parts: string[] = [];
  let line = '';
  for (const word of cue.text.split(' ')) {
    if (line && line.length + 1 + word.length > maxChars) {
      parts.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) parts.push(line);
  const total = parts.reduce((n, p) => n + p.length, 0);
  const span = cue.end - cue.start;
  const out: Cue[] = [];
  let at = cue.start;
  for (const text of parts) {
    const end = at + (span * text.length) / total;
    out.push({ start: at, end, text });
    at = end;
  }
  return out;
}

/** Maps Whisper segments of one chunk onto the video timeline. */
export function cuesFromSegments(
  segments: readonly Segment[],
  chunk: { mediaStart: number; rate: number; durationSec: number },
): Cue[] {
  const { mediaStart, rate, durationSec } = chunk;
  const out: Cue[] = [];
  for (const seg of segments) {
    const text = cleanText(seg.text);
    if (!text) continue;
    const s = Math.min(Math.max(0, seg.start), durationSec);
    let e = Math.min(seg.end ?? durationSec, durationSec);
    if (e - s < MIN_CUE_SEC) e = Math.min(s + MIN_CUE_SEC, Math.max(durationSec, s + MIN_CUE_SEC));
    out.push(...splitCue({ start: mediaStart + s * rate, end: mediaStart + e * rate, text }));
  }
  return out;
}

/**
 * All subtitles found so far for one video, on its timeline. Seeking back
 * shows them in sync, and ranges already heard are not transcribed again.
 */
export class CueStore {
  private cues: Cue[] = [];
  private ranges: [number, number][] = [];

  add(cues: readonly Cue[]): void {
    if (cues.length === 0) return;
    const from = Math.min(...cues.map((c) => c.start));
    const to = Math.max(...cues.map((c) => c.end));
    // A newer transcription of the same moment replaces the older one.
    this.cues = this.cues.filter((c) => c.end <= from || c.start >= to);
    this.cues.push(...cues);
    this.cues.sort((a, b) => a.start - b.start);
  }

  at(t: number): Cue | null {
    let found: Cue | null = null;
    for (const c of this.cues) {
      if (c.start > t) break;
      if (t < c.end) found = c; // the latest-starting cue wins on overlap
    }
    return found;
  }

  markCovered(from: number, to: number): void {
    if (!(to > from)) return;
    const all = [...this.ranges, [from, to] as [number, number]].sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const r of all) {
      const last = merged.at(-1);
      if (last && r[0] <= last[1] + 0.25) last[1] = Math.max(last[1], r[1]);
      else merged.push([r[0], r[1]]);
    }
    this.ranges = merged;
  }

  /** True when [from, to] was already transcribed. */
  covered(from: number, to: number): boolean {
    return this.ranges.some(([a, b]) => a <= from + 0.25 && b >= to - 0.25);
  }

  /** Forgets cues and covered time that end before `before`: keeps memory bounded on long live streams. */
  prune(before: number): void {
    this.cues = this.cues.filter((c) => c.end >= before);
    this.ranges = this.ranges.filter(([, b]) => b >= before);
  }

  get size(): number {
    return this.cues.length;
  }

  clear(): void {
    this.cues = [];
    this.ranges = [];
  }
}

/**
 * Live viewing: a phrase is transcribed after it was spoken, so its cue
 * usually arrives late. Late cues are shown at once, keeping their own
 * durations and order; the stored cues keep the true times for seeking back.
 */
export function scheduleLate(cues: readonly Cue[], now: number): Cue[] {
  const first = cues[0];
  if (!first) return [];
  const delta = now - first.start;
  if (delta <= 0) return []; // on time: the store shows them
  return cues.map((c) => ({ start: c.start + delta, end: c.end + delta, text: c.text }));
}

/**
 * What to show at video time t: a cue on time (seeking back, re-watching),
 * else the phrase being spoken right now (interim), else a late cue.
 */
export function visibleText(store: CueStore, late: readonly Cue[], t: number, interim?: string | null): string | null {
  const cue = store.at(t);
  if (cue) return cue.text;
  if (interim) return interim;
  for (const c of late) if (t >= c.start && t < c.end) return c.text;
  return null;
}
