import { browser } from 'wxt/browser';

/**
 * How generated subtitles look. Stored per device (local storage): size and
 * position depend on the screen, and range sliders write often.
 */

/** pace: rounded box, soft shadow. classic: YouTube's square box. outline: no box, text edge only. */
export type SubtitleLook = 'pace' | 'classic' | 'outline';
export const SUBTITLE_LOOKS: readonly SubtitleLook[] = ['pace', 'classic', 'outline'];

export interface SubtitleStyle {
  look: SubtitleLook;
  /** Text size relative to the default (about 4.2% of the player height). */
  size: number;
  /** Opacity of the box behind the text, 0–1 (pace and classic). */
  background: number;
  /** Extra height above the bottom margin, as a share of the player height. */
  position: number;
}

export const SIZE_MIN = 0.6;
export const SIZE_MAX = 2;
export const POSITION_MAX = 0.6;

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = { look: 'pace', size: 1, background: 0.7, position: 0 };

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

export function sanitizeSubtitleStyle(raw: unknown): SubtitleStyle {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof SubtitleStyle, unknown>>;
  const d = DEFAULT_SUBTITLE_STYLE;
  return {
    look: SUBTITLE_LOOKS.includes(r.look as SubtitleLook) ? (r.look as SubtitleLook) : d.look,
    size: clamp(num(r.size, d.size), SIZE_MIN, SIZE_MAX),
    background: clamp(num(r.background, d.background), 0, 1),
    position: clamp(num(r.position, d.position), 0, POSITION_MAX),
  };
}

export async function loadSubtitleStyle(): Promise<SubtitleStyle> {
  const { subtitleStyle } = await browser.storage.local.get('subtitleStyle');
  return sanitizeSubtitleStyle(subtitleStyle);
}

export async function saveSubtitleStyle(style: SubtitleStyle): Promise<void> {
  await browser.storage.local.set({ subtitleStyle: sanitizeSubtitleStyle(style) });
}

export function watchSubtitleStyle(onChange: (style: SubtitleStyle) => void): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area === 'local' && changes.subtitleStyle) onChange(sanitizeSubtitleStyle(changes.subtitleStyle.newValue));
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
