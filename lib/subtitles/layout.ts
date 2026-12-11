import { POSITION_MAX, type SubtitleStyle } from './style';

/** What the overlay needs to know about the player, in CSS pixels. */
export interface PlayerBox {
  width: number;
  height: number;
  /** YouTube's control bar is visible (not auto-hidden). */
  controlsShown: boolean;
  /** From the player's bottom edge to the top of the progress bar. */
  controlsHeight: number;
}

export interface SubtitleLayout {
  fontPx: number;
  /** Distance of the text's bottom edge from the player's bottom, controls hidden. */
  bottomPx: number;
  /** Extra lift while the controls show, so the text clears the progress bar. */
  liftPx: number;
}

/** Like YouTube: text height about 4.2% of the player height, narrow players limited by width. */
const FONT_PER_HEIGHT = 0.042;
const FONT_PER_WIDTH = 0.03;
export const FONT_MIN_PX = 12;
export const FONT_MAX_PX = 80;
/** Bottom margin with the controls hidden (YouTube's captions sit about 3% up). */
const SAFE_BOTTOM = 0.03;

export function subtitleLayout(box: PlayerBox, style: SubtitleStyle): SubtitleLayout {
  const base = Math.min(box.height * FONT_PER_HEIGHT, box.width * FONT_PER_WIDTH) * style.size;
  const fontPx = Math.round(Math.min(FONT_MAX_PX, Math.max(FONT_MIN_PX, base)));
  const bottomPx = Math.round(Math.max(8, box.height * SAFE_BOTTOM) + style.position * box.height);
  // Clear the progress bar with a small gap; only lift when the text would otherwise touch it.
  const clear = box.controlsHeight + Math.max(6, Math.round(box.height * 0.012));
  const liftPx = box.controlsShown ? Math.max(0, clear - bottomPx) : 0;
  return { fontPx, bottomPx, liftPx };
}

/** New position after dragging the text up by `dyPx` (negative = down). */
export function positionAfterDrag(start: number, dyPx: number, playerHeight: number): number {
  if (!(playerHeight > 0)) return start;
  const p = start + dyPx / playerHeight;
  return Math.round(Math.min(POSITION_MAX, Math.max(0, p)) * 1000) / 1000;
}

/**
 * Bridges short silences: when the text goes away, the last line stays for
 * `holdMs` so the box does not blink off and on between phrases (pauses in
 * speech are often 0.3–0.8 s).
 */
export class GapBridge {
  private shown: string | null = null;
  private emptySince: number | null = null;

  constructor(private readonly holdMs = 800) {}

  next(text: string | null, now: number): string | null {
    if (text) {
      this.shown = text;
      this.emptySince = null;
      return text;
    }
    if (this.shown === null) return null;
    this.emptySince ??= now;
    if (now - this.emptySince < this.holdMs) return this.shown;
    this.shown = null;
    return null;
  }

  /** Seeks: drop the held line at once. */
  clear(): void {
    this.shown = null;
    this.emptySince = null;
  }
}
