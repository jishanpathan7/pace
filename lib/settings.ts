export type Mode = 'auto' | 'suggest' | 'off';

export interface ChannelOverride {
  name: string;
  speed: number;
}

export interface Settings {
  mode: Mode;
  defaultSpeed: number;
  musicAt1x: boolean;
  shortsAt1x: boolean;
  /** Keyed by YouTube channel id (UC...). */
  channelOverrides: Record<string, ChannelOverride>;
  /** Show the speed pill in YouTube's control bar. */
  showPill: boolean;
  /** Show "12:27 left · ends 9:58 PM" next to YouTube's time. */
  showRemaining: boolean;
  /** Channels where the user dismissed the "Always X for this channel?" offer. */
  rememberDismissed: string[];
  /** Videos shorter than this many minutes play at 1x. 0 = off. */
  shortClipMinutes: number;
  /** Speed per YouTube category (e.g. "Education": 1.75). Music is handled by musicAt1x. */
  categorySpeeds: Record<string, number>;
  /** Highest speed for videos in a language you don't list. null = off. */
  otherLanguageSpeed: number | null;
  /** Languages you understand beyond your browser languages (primary subtags: "hi", "es"). */
  extraLanguages: string[];
}

export const SPEEDS = [1, 1.25, 1.5, 1.75, 2, 2.5, 3] as const;
export const SHORT_CLIP_OPTIONS = [0, 1, 2, 3, 5, 10] as const;
export const LANGUAGE_CAP_OPTIONS = [1, 1.25, 1.5] as const;

/** YouTube's upload categories, minus Music (it has its own switch). */
export const CATEGORIES = [
  'Education',
  'Science & Technology',
  'Howto & Style',
  'News & Politics',
  'People & Blogs',
  'Entertainment',
  'Comedy',
  'Gaming',
  'Film & Animation',
  'Sports',
  'Travel & Events',
  'Autos & Vehicles',
  'Pets & Animals',
  'Nonprofits & Activism',
] as const;
export const MIN_SPEED = 0.25;
export const MAX_SPEED = 3;

export const DEFAULT_SETTINGS: Settings = {
  mode: 'auto',
  defaultSpeed: 1.5,
  musicAt1x: true,
  shortsAt1x: true,
  channelOverrides: {},
  showPill: true,
  showRemaining: true,
  rememberDismissed: [],
  shortClipMinutes: 3,
  categorySpeeds: {},
  otherLanguageSpeed: 1.25,
  extraLanguages: [],
};

const MODES: readonly Mode[] = ['auto', 'suggest', 'off'];
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);

export function isValidSpeed(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= MIN_SPEED && value <= MAX_SPEED;
}

/**
 * Turns whatever is in storage (old versions, partial writes, manual edits)
 * into a complete, valid Settings object. Invalid fields fall back to defaults.
 */
export function sanitizeSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const overrides: Record<string, ChannelOverride> = {};
  if (r.channelOverrides && typeof r.channelOverrides === 'object') {
    for (const [id, value] of Object.entries(r.channelOverrides as Record<string, unknown>)) {
      const v = value as Partial<ChannelOverride> | null;
      if (id && v && isValidSpeed(v.speed)) {
        overrides[id] = { name: typeof v.name === 'string' ? v.name : id, speed: v.speed };
      }
    }
  }
  const categorySpeeds: Record<string, number> = {};
  if (r.categorySpeeds && typeof r.categorySpeeds === 'object') {
    for (const [category, speed] of Object.entries(r.categorySpeeds as Record<string, unknown>)) {
      if ((CATEGORIES as readonly string[]).includes(category) && isValidSpeed(speed)) categorySpeeds[category] = speed;
    }
  }
  return {
    mode: MODES.includes(r.mode as Mode) ? (r.mode as Mode) : DEFAULT_SETTINGS.mode,
    defaultSpeed: isValidSpeed(r.defaultSpeed) ? r.defaultSpeed : DEFAULT_SETTINGS.defaultSpeed,
    musicAt1x: bool(r.musicAt1x, DEFAULT_SETTINGS.musicAt1x),
    shortsAt1x: bool(r.shortsAt1x, DEFAULT_SETTINGS.shortsAt1x),
    channelOverrides: overrides,
    showPill: bool(r.showPill, DEFAULT_SETTINGS.showPill),
    showRemaining: bool(r.showRemaining, DEFAULT_SETTINGS.showRemaining),
    rememberDismissed: Array.isArray(r.rememberDismissed)
      ? [...new Set(r.rememberDismissed.filter((id): id is string => typeof id === 'string' && id.length > 0))]
      : [],
    shortClipMinutes: (SHORT_CLIP_OPTIONS as readonly unknown[]).includes(r.shortClipMinutes)
      ? (r.shortClipMinutes as number)
      : DEFAULT_SETTINGS.shortClipMinutes,
    categorySpeeds,
    otherLanguageSpeed:
      r.otherLanguageSpeed === null
        ? null
        : isValidSpeed(r.otherLanguageSpeed)
          ? r.otherLanguageSpeed
          : DEFAULT_SETTINGS.otherLanguageSpeed,
    extraLanguages: Array.isArray(r.extraLanguages)
      ? [...new Set(r.extraLanguages.filter((l): l is string => typeof l === 'string' && /^[a-z]{2,3}$/.test(l)))]
      : [],
  };
}

export function formatSpeed(speed: number): string {
  return `${Number(speed.toFixed(2))}×`;
}

/** Next preset above `rate`; wraps to 1x after the fastest. Used by the pill click. */
export function nextPreset(rate: number): number {
  return SPEEDS.find((s) => s > rate + 0.001) ?? SPEEDS[0];
}

/** Fine-tune by `delta` (pill scroll), clamped and rounded to 0.05. */
export function nudgeSpeed(rate: number, delta: number): number {
  const next = Math.round((rate + delta) * 20) / 20;
  return Math.min(MAX_SPEED, Math.max(MIN_SPEED, next));
}

/** Toolbar badge text: empty at 1x (nothing to say), else "1.5", "2", "1.25". */
export function badgeText(rate: number | null): string {
  if (rate === null || !Number.isFinite(rate) || Math.abs(rate - 1) < 0.001) return '';
  return String(Number(rate.toFixed(2)));
}
