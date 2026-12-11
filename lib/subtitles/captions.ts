import type { PlayerResponse } from '../controller';

/** A caption track YouTube offers for the video. "asr" = YouTube's own auto-captions. */
export interface CaptionTrack {
  languageCode: string;
  kind: 'asr' | 'manual';
}

export function captionTracks(response: PlayerResponse | undefined): CaptionTrack[] {
  const tracks = response?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  const out: CaptionTrack[] = [];
  for (const t of tracks) {
    if (typeof t?.languageCode !== 'string' || !t.languageCode) continue;
    out.push({ languageCode: t.languageCode, kind: t.kind === 'asr' ? 'asr' : 'manual' });
  }
  return out;
}

/**
 * Pace generates subtitles only when YouTube has no captions at all. Any
 * existing track (manual or auto) is better and free, and YouTube can
 * auto-translate any of them into English itself.
 */
export function needsGeneratedSubtitles(tracks: readonly CaptionTrack[]): boolean {
  return tracks.length === 0;
}

/**
 * True while YouTube itself draws caption text in the player. Live streams can
 * show live captions that the caption track list does not include; Pace then
 * hides its own text so the two never overlap.
 */
export function youtubeCaptionsShowing(player: ParentNode): boolean {
  for (const el of player.querySelectorAll('.ytp-caption-segment')) if (el.textContent?.trim()) return true;
  return false;
}

/**
 * Whisper's guess of the spoken language from one short phrase is noisy
 * (Hindi vs Urdu, mixed English). The language is fixed once `needed`
 * phrases have voted: the most common guess, earliest on a tie.
 */
export function lockedLanguage(votes: readonly string[], needed = 3): string | null {
  if (votes.length < needed) return null;
  const counts = new Map<string, number>();
  for (const v of votes) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: string | null = null;
  for (const v of votes) if (best === null || counts.get(v)! > counts.get(best)!) best = v;
  // Lock only on a clear majority. Scattered guesses (el, sv, sw…) mean the model is unsure: keep detecting per phrase.
  return best !== null && counts.get(best)! * 2 > votes.length ? best : null;
}
