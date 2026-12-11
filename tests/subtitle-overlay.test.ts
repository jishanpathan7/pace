import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { GapBridge, positionAfterDrag, subtitleLayout, type PlayerBox } from '@/lib/subtitles/layout';
import { adaptiveShadow, controlsHeight, createSubtitleOverlay } from '@/lib/subtitles/overlay';
import {
  DEFAULT_SUBTITLE_STYLE,
  loadSubtitleStyle,
  POSITION_MAX,
  sanitizeSubtitleStyle,
  saveSubtitleStyle,
  watchSubtitleStyle,
} from '@/lib/subtitles/style';

const style = DEFAULT_SUBTITLE_STYLE;
// YouTube's default player at 1280×800, as measured: the progress bar starts 62 px above the bottom.
const player: PlayerBox = { width: 880, height: 495, controlsShown: false, controlsHeight: 62 };

describe('subtitle style', () => {
  it('fills defaults and clamps bad values', () => {
    expect(sanitizeSubtitleStyle(undefined)).toEqual(DEFAULT_SUBTITLE_STYLE);
    expect(sanitizeSubtitleStyle({ look: 'neon', size: 9, background: -1, position: 'high' })).toEqual({
      look: 'pace',
      size: 2,
      background: 0,
      position: 0,
    });
    expect(sanitizeSubtitleStyle({ look: 'outline', size: 1.3, background: 0.4, position: 0.25 })).toEqual({
      look: 'outline',
      size: 1.3,
      background: 0.4,
      position: 0.25,
    });
  });

  it('saves to local storage and tells watchers', async () => {
    fakeBrowser.reset();
    const seen: unknown[] = [];
    const stop = watchSubtitleStyle((s) => seen.push(s));
    await saveSubtitleStyle({ ...style, look: 'classic', size: 1.5 });
    expect(await loadSubtitleStyle()).toEqual({ ...style, look: 'classic', size: 1.5 });
    expect(seen).toEqual([{ ...style, look: 'classic', size: 1.5 }]);
    stop();
  });
});

describe('subtitle layout', () => {
  it('sizes text like YouTube: about 4.2% of the player height', () => {
    expect(subtitleLayout(player, style).fontPx).toBe(21);
    expect(subtitleLayout({ ...player, width: 1920, height: 1080 }, style).fontPx).toBe(45); // fullscreen 1080p
    expect(subtitleLayout(player, { ...style, size: 1.5 }).fontPx).toBe(31);
  });

  it('keeps text readable in small players and sane in huge ones', () => {
    expect(subtitleLayout({ ...player, width: 400, height: 225 }, { ...style, size: 0.6 }).fontPx).toBe(12);
    expect(subtitleLayout({ ...player, width: 3840, height: 2160 }, { ...style, size: 2 }).fontPx).toBe(80);
  });

  it('lets a narrow player limit the size by width', () => {
    expect(subtitleLayout({ ...player, width: 360, height: 640 }, style).fontPx).toBe(12); // 10.8 by width, floored at 12
    expect(subtitleLayout({ ...player, width: 600, height: 640 }, style).fontPx).toBe(18);
  });

  it('sits 3% above the bottom with the controls hidden', () => {
    const l = subtitleLayout(player, style);
    expect(l.bottomPx).toBe(15);
    expect(l.liftPx).toBe(0);
  });

  it('lifts just above the progress bar while the controls show', () => {
    const l = subtitleLayout({ ...player, controlsShown: true }, style);
    expect(l.bottomPx + l.liftPx).toBe(62 + 6);
    // Bigger controls (fullscreen, big mode) are measured, so the lift follows.
    const fs = subtitleLayout({ width: 1920, height: 1080, controlsShown: true, controlsHeight: 90 }, style);
    expect(fs.bottomPx + fs.liftPx).toBe(90 + 13);
  });

  it('does not lift text the user already placed above the controls', () => {
    const high = subtitleLayout({ ...player, controlsShown: true }, { ...style, position: 0.3 });
    expect(high.liftPx).toBe(0);
    expect(high.bottomPx).toBe(163); // 3% margin + 30% of 495 px
  });
});

describe('dragging the subtitles', () => {
  it('moves by the dragged share of the player height, within limits', () => {
    expect(positionAfterDrag(0, 99, 495)).toBe(0.2);
    expect(positionAfterDrag(0.2, -500, 495)).toBe(0);
    expect(positionAfterDrag(0.5, 400, 495)).toBe(POSITION_MAX);
    expect(positionAfterDrag(0.1, 10, 0)).toBe(0.1);
  });
});

describe('gaps between lines', () => {
  it('holds the last line through a short silence, then lets go', () => {
    const g = new GapBridge(400);
    expect(g.next('Hello there.', 0)).toBe('Hello there.');
    expect(g.next(null, 100)).toBe('Hello there.');
    expect(g.next(null, 450)).toBe('Hello there.');
    expect(g.next('Next line.', 480)).toBe('Next line.'); // no blink between the two
    expect(g.next(null, 500)).toBe('Next line.');
    expect(g.next(null, 901)).toBeNull();
  });

  it('drops the held line at once on a seek', () => {
    const g = new GapBridge(400);
    g.next('Before the seek.', 0);
    g.clear();
    expect(g.next(null, 10)).toBeNull();
  });
});

describe('contrast', () => {
  it('strengthens the letter edge as the box gets lighter', () => {
    expect(adaptiveShadow(0.75)).toBe('0 1px 1px rgba(0, 0, 0, 0.35)');
    expect(adaptiveShadow(0.3)).toContain('0.65');
    expect(adaptiveShadow(0)).toContain('0.95');
  });
});

describe('overlay in the player', () => {
  beforeAll(() => {
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    Element.prototype.setPointerCapture ??= () => undefined;
  });

  function setup(onMove?: (p: number) => void) {
    const p = document.createElement('div');
    p.className = 'ytp-autohide';
    Object.defineProperty(p, 'clientWidth', { value: 880 });
    Object.defineProperty(p, 'clientHeight', { value: 495 });
    document.body.append(p);
    const overlay = createSubtitleOverlay(style, onMove);
    overlay.layout(p);
    const root = overlay.host.shadowRoot!;
    const text = root.querySelector<HTMLElement>('.text')!;
    return { p, overlay, text, root };
  }

  const pointer = (type: string, clientY: number) => {
    const e = new MouseEvent(type, { bubbles: true, composed: true, button: 0, clientY });
    Object.defineProperty(e, 'pointerId', { value: 1 });
    return e;
  };

  it('places itself in the player with YouTube-like size and margin', () => {
    const { p, overlay } = setup();
    expect(overlay.host.parentElement).toBe(p);
    expect(overlay.host.style.getPropertyValue('--size')).toBe('21px');
    expect(overlay.host.style.getPropertyValue('--bottom')).toBe('15px');
    expect(overlay.host.dataset.look).toBe('pace');
    overlay.remove();
  });

  it('fades text in, swaps lines in place, and keeps words while fading out', () => {
    vi.useFakeTimers();
    const { overlay, text } = setup();
    overlay.setText('First line.', 0);
    expect(text.classList.contains('on')).toBe(true);
    overlay.setText('Second line.', 100);
    expect(text.textContent).toBe('Second line.');
    overlay.setText(null, 200);
    expect(text.classList.contains('on')).toBe(true); // short gap: still shown
    overlay.setText(null, 1100);
    expect(text.classList.contains('on')).toBe(false);
    expect(text.textContent).toBe('Second line.'); // fading out with its words
    vi.advanceTimersByTime(250);
    expect(text.textContent).toBe('');
    overlay.remove();
    vi.useRealTimers();
  });

  it('applies a new look and background at once', () => {
    const { overlay } = setup();
    overlay.setStyle({ ...style, look: 'classic', background: 0.3, size: 1.5 });
    expect(overlay.host.dataset.look).toBe('classic');
    expect(overlay.host.style.getPropertyValue('--bg')).toBe('0.3');
    expect(overlay.host.style.getPropertyValue('--size')).toBe('31px');
    overlay.remove();
  });

  it('moves with a drag, saves the new height, and keeps the click from YouTube', () => {
    const moved: number[] = [];
    const { p, overlay, text } = setup((pos) => moved.push(pos));
    const playerClicks = vi.fn();
    p.addEventListener('pointerdown', playerClicks);
    p.addEventListener('click', playerClicks);
    overlay.setText('Drag me.', 0);
    text.dispatchEvent(pointer('pointerdown', 400));
    text.dispatchEvent(pointer('pointermove', 301)); // 99 px up
    expect(overlay.host.style.getPropertyValue('--bottom')).toBe(`${15 + 99}px`);
    text.dispatchEvent(pointer('pointerup', 301));
    text.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    expect(moved).toEqual([0.2]);
    expect(playerClicks).not.toHaveBeenCalled();
    overlay.remove();
  });

  it('treats a click without movement as no move', () => {
    const moved: number[] = [];
    const { overlay, text } = setup((pos) => moved.push(pos));
    overlay.setText('Just a click.', 0);
    text.dispatchEvent(pointer('pointerdown', 400));
    text.dispatchEvent(pointer('pointerup', 401));
    expect(moved).toEqual([]);
    overlay.remove();
  });
});

describe('measuring YouTube\'s controls', () => {
  function player(barTop: number | null, chromeTop = 436) {
    const p = document.createElement('div');
    Object.defineProperty(p, 'clientHeight', { value: 495 });
    if (barTop === null) return p;
    const chrome = document.createElement('div');
    chrome.className = 'ytp-chrome-bottom';
    const bar = document.createElement('div');
    bar.className = 'ytp-progress-bar-container';
    chrome.append(bar);
    p.append(chrome);
    // jsdom has no layout: give the offsets YouTube has (bar 3 px above the control bar at 436 px).
    Object.defineProperties(bar, { offsetTop: { value: barTop }, offsetParent: { value: chrome } });
    Object.defineProperties(chrome, { offsetTop: { value: chromeTop }, offsetParent: { value: p } });
    return p;
  }

  it('reads the height of the controls from layout offsets', () => {
    expect(controlsHeight(player(-3))).toBe(62);
  });

  it('refuses impossible values seen while YouTube lays out the page', () => {
    expect(controlsHeight(player(-3, 0))).toBeNull(); // bar at the top: 498 px "controls"
    expect(controlsHeight(player(-3, 600))).toBeNull(); // bar below the player
    expect(controlsHeight(player(null))).toBeNull(); // no controls at all
  });
});
