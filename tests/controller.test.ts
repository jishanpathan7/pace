import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createController,
  FLUSH_SAVED_MS,
  IGNORE_RATECHANGE_MS,
  MANUAL_SETTLE_MS,
  type ControllerUi,
  type PlayerElement,
  type PlayerResponse,
  type Surface,
} from '@/lib/controller';
import { DEFAULT_SETTINGS, type Settings } from '@/lib/settings';

/** Media element stand-in: like browsers, setting playbackRate fires 'ratechange'. */
class FakeVideo extends EventTarget {
  private rate = 1;
  paused = false;
  ended = false;
  currentTime = 0;
  get playbackRate() {
    return this.rate;
  }
  set playbackRate(value: number) {
    this.rate = value;
    this.dispatchEvent(new Event('ratechange'));
  }
}

interface FakeVideoInfo {
  id: string;
  channelId?: string;
  author?: string;
  category?: string;
  isLive?: boolean;
  lengthSeconds?: number;
  /** Auto-caption (spoken) language. */
  asr?: string;
  /** Simulates YouTube's lag: player response still describes the previous video. */
  responseId?: string;
}

function setup(initialSettings: Settings | null = { ...DEFAULT_SETTINGS }) {
  let clock = 1_000_000;
  const video = new FakeVideo();
  let info: FakeVideoInfo = { id: 'vid1', channelId: 'UC1', category: 'Education' };
  let isShort = false;
  let urlVideoId: string | null = 'vid1';

  const player = document.createElement('div') as unknown as PlayerElement;
  player.getVideoData = () => ({ video_id: info.id, author: info.author ?? 'Chan', isLive: info.isLive ?? false });
  player.getPlayerResponse = (): PlayerResponse => ({
    videoDetails: {
      videoId: info.responseId ?? info.id,
      channelId: info.channelId,
      author: info.author ?? 'Chan',
      lengthSeconds: info.lengthSeconds !== undefined ? String(info.lengthSeconds) : undefined,
    },
    microformat: { playerMicroformatRenderer: { category: info.category } },
    captions: info.asr
      ? { playerCaptionsTracklistRenderer: { captionTracks: [{ languageCode: 'fr' }, { languageCode: info.asr, kind: 'asr' }] } }
      : undefined,
  });
  // YouTube's API caps at 2x.
  player.setPlaybackRate = vi.fn((rate: number) => {
    video.playbackRate = Math.min(rate, 2);
  });

  const ui = {
    suggest: vi.fn<ControllerUi['suggest']>(),
    applied: vi.fn<ControllerUi['applied']>(),
    hide: vi.fn<ControllerUi['hide']>(),
  };
  const onContext = vi.fn();
  const onSaved = vi.fn();
  const onManual = vi.fn();

  const controller = createController({
    findSurface: (): Surface => ({ player, video: video as unknown as HTMLVideoElement, isShort, urlVideoId }),
    now: () => clock,
    browserLanguages: () => ['en-US'],
    ui,
    onContext,
    onSaved,
    onManual,
  });
  if (initialSettings) controller.setSettings(initialSettings);

  return {
    controller,
    video,
    player,
    ui,
    onContext,
    onSaved,
    onManual,
    advance(ms: number) {
      clock += ms;
    },
    load(next: FakeVideoInfo) {
      info = next;
    },
    setShort(value: boolean) {
      isShort = value;
    },
    setUrlVideoId(id: string | null) {
      urlVideoId = id;
    },
    /** The user picks a speed in YouTube's menu, well after our own change. */
    userSetsRate(rate: number) {
      clock += IGNORE_RATECHANGE_MS + 1;
      video.playbackRate = rate;
    },
  };
}

describe('controller — auto mode', () => {
  it('applies the default speed through the player API and confirms it', () => {
    const t = setup();
    expect(t.player.setPlaybackRate).toHaveBeenCalledWith(1.5);
    expect(t.video.playbackRate).toBe(1.5);
    expect(t.ui.applied).toHaveBeenCalledWith(t.player, { speed: 1.5, reason: 'default' }, expect.anything());
    expect(t.onContext).toHaveBeenCalledWith(
      expect.objectContaining({ videoId: 'vid1', channelId: 'UC1', category: 'Education', isMusic: false }),
      { speed: 1.5, reason: 'default' },
    );
  });

  it('does nothing before settings arrive', () => {
    const t = setup(null);
    t.controller.tick();
    expect(t.player.setPlaybackRate).not.toHaveBeenCalled();
    expect(t.video.playbackRate).toBe(1);
  });

  it('does not show the confirmation when the rate already matches', () => {
    const t = setup(null);
    t.video.playbackRate = 1.5; // YouTube kept the rate from the last video
    t.controller.setSettings({ ...DEFAULT_SETTINGS });
    expect(t.ui.applied).not.toHaveBeenCalled();
  });

  it('plays music at 1x', () => {
    const t = setup();
    t.load({ id: 'song', channelId: 'UC2', category: 'Music' });
    t.controller.tick();
    expect(t.video.playbackRate).toBe(1);
  });

  it('plays Shorts at 1x', () => {
    const t = setup();
    t.setShort(true);
    t.load({ id: 'short1', channelId: 'UC2' });
    t.controller.tick();
    expect(t.video.playbackRate).toBe(1);
  });

  it('uses a channel override, even for music', () => {
    const t = setup({ ...DEFAULT_SETTINGS, channelOverrides: { UC9: { name: 'Pod', speed: 2 } } });
    t.load({ id: 'ep1', channelId: 'UC9', category: 'Music' });
    t.controller.tick();
    expect(t.video.playbackRate).toBe(2);
  });

  it('sets speeds above 2x on the media element when the player API caps them', () => {
    const t = setup({ ...DEFAULT_SETTINGS, defaultSpeed: 2.5 });
    expect(t.player.setPlaybackRate).toHaveBeenCalledWith(2.5);
    expect(t.video.playbackRate).toBe(2.5);
    // The intermediate clamp to 2x must not count as a user change.
    t.advance(IGNORE_RATECHANGE_MS + 1);
    t.controller.tick();
    expect(t.video.playbackRate).toBe(2.5);
  });
});

describe('controller — respecting the user', () => {
  it('keeps a manual speed change for the rest of that video', () => {
    const t = setup();
    t.userSetsRate(1.25);
    expect(t.ui.hide).toHaveBeenCalled();
    t.controller.tick();
    t.advance(5000);
    t.controller.tick();
    expect(t.video.playbackRate).toBe(1.25);
  });

  it('applies the rules again on the next video', () => {
    const t = setup();
    t.userSetsRate(1);
    t.load({ id: 'vid2', channelId: 'UC1', category: 'Education' });
    t.controller.tick();
    expect(t.video.playbackRate).toBe(1.5);
  });

  it('re-asserts the rate if YouTube resets it outside the user path (no ratechange seen)', () => {
    const t = setup();
    // Simulate a silent reset: change the rate without the user-detection window logic firing.
    t.advance(100);
    t.video.playbackRate = 1; // inside the ignore window → not treated as the user
    t.controller.tick();
    expect(t.video.playbackRate).toBe(1.5);
  });
});

describe('controller — ads', () => {
  it('does not touch ads and applies once the video starts', () => {
    const t = setup(null);
    t.player.classList.add('ad-showing');
    t.controller.setSettings({ ...DEFAULT_SETTINGS });
    t.controller.tick();
    expect(t.player.setPlaybackRate).not.toHaveBeenCalled();
    t.player.classList.remove('ad-showing');
    t.controller.tick();
    expect(t.video.playbackRate).toBe(1.5);
  });

  it('does not treat the post-ad reset as a user change and restores the speed', () => {
    const t = setup();
    t.advance(IGNORE_RATECHANGE_MS + 1);
    // Mid-roll ad: YouTube plays it at 1x.
    t.player.classList.add('ad-showing');
    t.controller.tick();
    t.video.playbackRate = 1;
    t.advance(30_000);
    t.controller.tick(); // still in the ad
    t.player.classList.remove('ad-showing');
    t.advance(200);
    t.video.playbackRate = 1; // YouTube resets as the video resumes
    t.controller.tick();
    expect(t.video.playbackRate).toBe(1.5);
  });
});

describe('controller — loading', () => {
  it('waits while the player response still describes the previous video', () => {
    const t = setup();
    t.userSetsRate(1);
    t.load({ id: 'vid2', channelId: 'UC2', category: 'Music', responseId: 'vid1' });
    t.controller.tick();
    expect(t.video.playbackRate).toBe(1); // nothing applied yet
    expect(t.onContext).toHaveBeenCalledTimes(1);
    t.load({ id: 'vid2', channelId: 'UC2', category: 'Music' });
    t.controller.tick();
    expect(t.onContext).toHaveBeenLastCalledWith(expect.objectContaining({ videoId: 'vid2' }), {
      speed: 1,
      reason: 'music',
    });
  });

  it('keeps the toast when settings change on the same video, hides it on a new video', () => {
    const t = setup();
    t.ui.hide.mockClear();
    t.controller.setSettings({ ...DEFAULT_SETTINGS, channelOverrides: { UC1: { name: 'Chan', speed: 1.5 } } });
    expect(t.ui.hide).not.toHaveBeenCalled();
    t.load({ id: 'vid2', channelId: 'UC1' });
    t.controller.tick();
    expect(t.ui.hide).toHaveBeenCalled();
  });

  it('re-runs the rules for the open video when settings change', () => {
    const t = setup();
    t.userSetsRate(1.25);
    t.controller.setSettings({ ...DEFAULT_SETTINGS, channelOverrides: { UC1: { name: 'Chan', speed: 2 } } });
    expect(t.video.playbackRate).toBe(2);
  });
});

describe('controller — suggest and off modes', () => {
  it('suggest: offers speeds once per video and applies only the pick', () => {
    const t = setup({ ...DEFAULT_SETTINGS, mode: 'suggest' });
    expect(t.ui.suggest).toHaveBeenCalledTimes(1);
    expect(t.video.playbackRate).toBe(1);
    t.controller.tick();
    expect(t.ui.suggest).toHaveBeenCalledTimes(1);

    const onPick = t.ui.suggest.mock.calls[0]![2];
    onPick(2);
    expect(t.video.playbackRate).toBe(2);
    t.advance(IGNORE_RATECHANGE_MS + 1);
    t.controller.tick();
    expect(t.video.playbackRate).toBe(2);
  });

  it('suggest: a late pick for a previous video is ignored', () => {
    const t = setup({ ...DEFAULT_SETTINGS, mode: 'suggest' });
    const onPick = t.ui.suggest.mock.calls[0]![2];
    t.load({ id: 'vid2', channelId: 'UC1' });
    t.controller.tick();
    onPick(2);
    expect(t.video.playbackRate).toBe(1);
  });

  it('off: never changes the speed', () => {
    const t = setup({ ...DEFAULT_SETTINGS, mode: 'off' });
    t.controller.tick();
    expect(t.player.setPlaybackRate).not.toHaveBeenCalled();
    expect(t.ui.suggest).not.toHaveBeenCalled();
  });
});

describe('controller — time saved', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup(); // playing at 1.5x
  });

  function play(seconds: number) {
    for (let i = 0; i < seconds; i++) {
      t.advance(1000);
      t.video.currentTime += t.video.playbackRate;
      t.controller.tick();
    }
  }

  it('reports seconds saved on flush', () => {
    t.controller.tick(); // first sample
    play(30); // 45 s of video in 30 s → 15 s saved
    t.controller.flush();
    const total = t.onSaved.mock.calls.reduce((sum, [s]) => sum + (s as number), 0);
    expect(total).toBeCloseTo(15);
  });

  it('flushes on its own every FLUSH_SAVED_MS', () => {
    t.controller.tick();
    play(FLUSH_SAVED_MS / 1000 + 1);
    expect(t.onSaved).toHaveBeenCalled();
  });

  it('does not count paused time, ads or seeks', () => {
    t.controller.tick();
    t.video.paused = true;
    play(10);
    t.video.paused = false;
    t.player.classList.add('ad-showing');
    play(10);
    t.player.classList.remove('ad-showing');
    t.controller.tick();
    t.advance(1000);
    t.video.currentTime += 600; // seek
    t.controller.tick();
    t.controller.flush();
    expect(t.onSaved).not.toHaveBeenCalled();
  });
});

describe('controller — manual changes for smart remember', () => {
  it('reports the final speed once the user stops changing it', () => {
    const t = setup();
    t.userSetsRate(1.75);
    t.advance(500);
    t.video.playbackRate = 2; // pressed ">" again
    t.controller.tick();
    expect(t.onManual).not.toHaveBeenCalled();
    t.advance(MANUAL_SETTLE_MS);
    t.controller.tick();
    expect(t.onManual).toHaveBeenCalledTimes(1);
    expect(t.onManual).toHaveBeenCalledWith({ videoId: 'vid1', channelId: 'UC1', channelName: 'Chan', speed: 2 });
    t.advance(MANUAL_SETTLE_MS);
    t.controller.tick();
    expect(t.onManual).toHaveBeenCalledTimes(1);
  });

  it('reports a pending change right away when the next video starts', () => {
    const t = setup();
    t.userSetsRate(1.25);
    t.load({ id: 'vid2', channelId: 'UC1', category: 'Education' });
    t.controller.tick();
    expect(t.onManual).toHaveBeenCalledWith(expect.objectContaining({ videoId: 'vid1', speed: 1.25 }));
  });

  it('ignores picks equal to what the rules chose, and live streams', () => {
    const t = setup();
    t.userSetsRate(1.25);
    t.advance(100);
    t.video.playbackRate = 1.5; // back to the rule speed
    t.advance(MANUAL_SETTLE_MS + 1);
    t.controller.tick();
    expect(t.onManual).not.toHaveBeenCalled();

    t.load({ id: 'live1', channelId: 'UC1', isLive: true });
    t.controller.tick();
    t.userSetsRate(1.25);
    t.advance(MANUAL_SETTLE_MS + 1);
    t.controller.tick();
    expect(t.onManual).not.toHaveBeenCalled();
  });
});

describe('controller — userSetRate (player pill, popup)', () => {
  it('applies the pick, reports it, and keeps it after an ad reset', () => {
    const t = setup();
    t.controller.userSetRate(2.5);
    expect(t.video.playbackRate).toBe(2.5);
    t.advance(MANUAL_SETTLE_MS + 1);
    t.controller.tick();
    expect(t.onManual).toHaveBeenCalledWith(expect.objectContaining({ speed: 2.5 }));

    t.player.classList.add('ad-showing');
    t.controller.tick();
    t.video.playbackRate = 1;
    t.player.classList.remove('ad-showing');
    t.advance(200);
    t.controller.tick();
    expect(t.video.playbackRate).toBe(2.5);
  });

  it('does nothing during an ad', () => {
    const t = setup();
    t.player.classList.add('ad-showing');
    t.controller.userSetRate(2);
    expect(t.video.playbackRate).toBe(1.5);
  });

  it('works in off mode (the user asked explicitly)', () => {
    const t = setup({ ...DEFAULT_SETTINGS, mode: 'off' });
    t.controller.userSetRate(1.75);
    expect(t.video.playbackRate).toBe(1.75);
  });
});

describe('controller — new rules from player data', () => {
  it('treats auto-generated Topic channels as music', () => {
    const t = setup();
    t.load({ id: 'track', channelId: 'UC7', author: 'Rick Astley - Topic', category: 'Entertainment' });
    t.controller.tick();
    expect(t.video.playbackRate).toBe(1);
    expect(t.onContext).toHaveBeenLastCalledWith(expect.objectContaining({ isMusic: true }), { speed: 1, reason: 'music' });
  });

  it('plays short clips at 1x using lengthSeconds', () => {
    const t = setup();
    t.load({ id: 'clip', channelId: 'UC1', category: 'Education', lengthSeconds: 95 });
    t.controller.tick();
    expect(t.video.playbackRate).toBe(1);
    expect(t.onContext).toHaveBeenLastCalledWith(expect.objectContaining({ durationSec: 95 }), {
      speed: 1,
      reason: 'short-clip',
    });
  });

  it('reads the spoken language from auto-captions and caps other languages', () => {
    const t = setup();
    t.load({ id: 'hindi', channelId: 'UC8', category: 'People & Blogs', lengthSeconds: 3600, asr: 'hi' });
    t.controller.tick();
    expect(t.video.playbackRate).toBe(1.25);
    expect(t.ui.applied).toHaveBeenLastCalledWith(
      t.player,
      { speed: 1.25, reason: 'language' },
      expect.objectContaining({ language: 'hi' }),
    );
  });

  it('explains the language cap even when the rate was already right', () => {
    const t = setup(null);
    t.video.playbackRate = 1.25; // YouTube restored the session speed
    t.load({ id: 'hindi', channelId: 'UC8', lengthSeconds: 3600, asr: 'hi' });
    t.controller.setSettings({ ...DEFAULT_SETTINGS });
    expect(t.ui.applied).toHaveBeenCalledWith(t.player, { speed: 1.25, reason: 'language' }, expect.anything());
  });

  it('lifts the cap once the language is added', () => {
    const t = setup();
    t.load({ id: 'hindi', channelId: 'UC8', lengthSeconds: 3600, asr: 'hi' });
    t.controller.tick();
    t.controller.setSettings({ ...DEFAULT_SETTINGS, extraLanguages: ['hi'] });
    expect(t.video.playbackRate).toBe(1.5);
  });

  it('does not cap your browser language', () => {
    const t = setup();
    t.load({ id: 'eng', channelId: 'UC8', lengthSeconds: 3600, asr: 'en' });
    t.controller.tick();
    expect(t.video.playbackRate).toBe(1.5);
  });
});

describe('controller — YouTube player API missing (fallback)', () => {
  it('still applies the default speed using the video id from the address', () => {
    const t = setup(null);
    delete (t.player as Partial<PlayerElement>).getVideoData;
    delete (t.player as Partial<PlayerElement>).getPlayerResponse;
    t.controller.setSettings({ ...DEFAULT_SETTINGS });
    expect(t.video.playbackRate).toBe(1.5);
    expect(t.onContext).toHaveBeenLastCalledWith(expect.objectContaining({ videoId: 'vid1', channelId: null }), {
      speed: 1.5,
      reason: 'default',
    });
  });

  it('re-runs rules when the address changes to a new video', () => {
    const t = setup(null);
    delete (t.player as Partial<PlayerElement>).getVideoData;
    delete (t.player as Partial<PlayerElement>).getPlayerResponse;
    t.controller.setSettings({ ...DEFAULT_SETTINGS });
    t.userSetsRate(1);
    t.setUrlVideoId('vid2');
    t.controller.tick();
    expect(t.video.playbackRate).toBe(1.5);
  });
});
