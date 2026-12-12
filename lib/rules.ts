import type { Settings } from './settings';

/** What we know about the video that is playing. Built from YouTube's player response. */
export interface VideoContext {
  videoId: string;
  channelId: string | null;
  channelName: string | null;
  /** YouTube category, e.g. "Music", "Education". Chosen by the uploader. */
  category: string | null;
  /** Category "Music", or an auto-generated "<Artist> - Topic" channel. */
  isMusic: boolean;
  /** Length in seconds; null when unknown (live, still loading). */
  durationSec: number | null;
  /** Language of the audio the viewer hears ("en", "hi"), see spokenLanguage; null when unknown. */
  language: string | null;
  isShort: boolean;
  isLive: boolean;
}

export type Reason = 'channel' | 'live' | 'shorts' | 'music' | 'short-clip' | 'language' | 'category' | 'default';

export interface Decision {
  speed: number;
  reason: Reason;
}

const TOPIC_CHANNEL = /\s-\sTopic$/;

export function isMusicVideo(category: string | null, channelName: string | null): boolean {
  return category === 'Music' || (!!channelName && TOPIC_CHANNEL.test(channelName));
}

/**
 * Picks the speed for a video. First match wins:
 * 1. your saved channel speed
 * 2. live → 1x (cannot play faster than the live edge)
 * 3. Shorts → 1x (switch)
 * 4. music → 1x (switch)
 * 5. short clips → 1x (under N minutes; not Shorts, they follow their own switch)
 * 6. category speed, else your default
 *    …capped for languages you don't understand.
 */
export function resolveSpeed(ctx: VideoContext, settings: Settings, languages: ReadonlySet<string>): Decision {
  const override = ctx.channelId ? settings.channelOverrides[ctx.channelId] : undefined;
  if (override) return { speed: override.speed, reason: 'channel' };
  if (ctx.isLive) return { speed: 1, reason: 'live' };
  if (ctx.isShort && settings.shortsAt1x) return { speed: 1, reason: 'shorts' };
  if (ctx.isMusic && settings.musicAt1x) return { speed: 1, reason: 'music' };
  if (
    !ctx.isShort &&
    settings.shortClipMinutes > 0 &&
    ctx.durationSec !== null &&
    ctx.durationSec < settings.shortClipMinutes * 60
  ) {
    return { speed: 1, reason: 'short-clip' };
  }

  const categorySpeed = ctx.category ? settings.categorySpeeds[ctx.category] : undefined;
  const base: Decision =
    categorySpeed !== undefined ? { speed: categorySpeed, reason: 'category' } : { speed: settings.defaultSpeed, reason: 'default' };

  const cap = settings.otherLanguageSpeed;
  if (cap !== null && ctx.language && !languages.has(ctx.language) && cap < base.speed) {
    return { speed: cap, reason: 'language' };
  }
  return base;
}
