import type { Surface } from './controller';
import { formatSpeed, nextPreset, nudgeSpeed } from './settings';
import { remainingLabel } from './time';

/*
 * Pace's additions to YouTube's control bar: a speed pill and a
 * "time left at this speed" label. YouTube enforces Trusted Types, so
 * nodes are built with createElement / textContent only. If YouTube moves
 * its controls and an anchor is missing, the element is simply not shown.
 */

const WHEEL_STEP_PX = 40; // trackpads send many small deltas; one step per ~40px

const PILL_CSS = `
  :host { all: initial; display: inline-flex; align-items: center; height: 100%; vertical-align: top; }
  button {
    all: unset; box-sizing: border-box; cursor: pointer; user-select: none;
    display: inline-flex; align-items: center; gap: 5px;
    height: 28px; margin: 0 6px; padding: 0 10px; border-radius: 999px;
    background: rgba(255, 255, 255, 0.14); color: #fff;
    font: 500 13px/1 "YouTube Sans", Roboto, Arial, sans-serif; font-variant-numeric: tabular-nums;
  }
  button:hover { background: rgba(255, 255, 255, 0.24); }
  button:focus-visible { outline: 2px solid #fff; outline-offset: 1px; }
  .icon { color: #ff3d3d; font-size: 9px; letter-spacing: -2px; }
  button.normal .icon { color: rgba(255, 255, 255, 0.6); }
`;

const LABEL_CSS = `
  :host { all: initial; display: inline-flex; align-items: center; height: 100%; vertical-align: top; }
  span {
    padding: 0 8px; white-space: nowrap; color: rgba(255, 255, 255, 0.72);
    font: 400 13px/1 "YouTube Sans", Roboto, Arial, sans-serif; font-variant-numeric: tabular-nums;
  }
`;

export interface PlayerChromeOptions {
  showPill: boolean;
  showRemaining: boolean;
  isLive: boolean;
}

export function createPlayerChrome(onSetRate: (rate: number) => void) {
  let pillHost: HTMLElement | null = null;
  let pillButton: HTMLButtonElement | null = null;
  let pillValue: HTMLSpanElement | null = null;
  let labelHost: HTMLElement | null = null;
  let labelText: HTMLSpanElement | null = null;
  let currentRate = 1;
  let wheelAccum = 0;
  /** Result of the last fit check, keyed by player width and label length. */
  let fitKey = '';
  let fits = true;

  function buildPill(): void {
    pillHost = document.createElement('pace-pill');
    const root = pillHost.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = PILL_CSS;
    pillButton = document.createElement('button');
    pillButton.type = 'button';
    pillButton.title = 'Pace: click for next speed, scroll to fine-tune, double-click for 1×';
    const icon = document.createElement('span');
    icon.className = 'icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '▶▶';
    pillValue = document.createElement('span');
    pillButton.append(icon, pillValue);
    root.append(style, pillButton);

    // Keep our events away from the player (click = play/pause, dblclick = fullscreen).
    for (const type of ['click', 'dblclick', 'mousedown', 'keydown'] as const) {
      pillHost.addEventListener(type, (e) => e.stopPropagation());
    }
    pillButton.addEventListener('click', () => onSetRate(nextPreset(currentRate)));
    pillButton.addEventListener('dblclick', () => onSetRate(1));
    pillButton.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onSetRate(nudgeSpeed(currentRate, 0.25));
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onSetRate(nudgeSpeed(currentRate, -0.25));
      else return;
      e.preventDefault();
    });
    pillButton.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        wheelAccum += e.deltaY;
        if (Math.abs(wheelAccum) < WHEEL_STEP_PX) return;
        const steps = Math.trunc(wheelAccum / WHEEL_STEP_PX);
        wheelAccum -= steps * WHEEL_STEP_PX;
        onSetRate(nudgeSpeed(currentRate, -steps * 0.05)); // scroll up = faster
      },
      { passive: false },
    );
  }

  function buildLabel(): void {
    labelHost = document.createElement('pace-remaining');
    const root = labelHost.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = LABEL_CSS;
    labelText = document.createElement('span');
    root.append(style, labelText);
  }

  function hidePill(): void {
    pillHost?.remove();
  }

  function hideLabel(): void {
    labelHost?.remove();
  }

  return {
    sync(surface: Surface, options: PlayerChromeOptions): void {
      const { player, video } = surface;
      const isAd = !!player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting'));
      if (!player || !video || surface.isShort || isAd) {
        hidePill();
        hideLabel();
        return;
      }
      currentRate = video.playbackRate;

      const rightControls = player.querySelector('.ytp-right-controls');
      if (options.showPill && rightControls) {
        if (!pillHost) buildPill();
        if (pillHost!.parentElement !== rightControls) rightControls.prepend(pillHost!);
        pillValue!.textContent = formatSpeed(currentRate);
        pillButton!.className = Math.abs(currentRate - 1) < 0.001 ? 'normal' : '';
        pillButton!.setAttribute('aria-label', `Playback speed ${formatSpeed(currentRate)}`);
      } else {
        hidePill();
      }

      const timeDisplay = player.querySelector('.ytp-time-display');
      const text =
        options.showRemaining && !options.isLive
          ? remainingLabel(video.duration, video.currentTime, currentRate, new Date())
          : null;
      if (!text || !timeDisplay?.parentElement) {
        hideLabel();
        return;
      }
      if (!labelHost) buildLabel();
      if (labelText!.textContent !== text) labelText!.textContent = text;

      // YouTube's controls are flex items: an extra label does not overflow, it squeezes
      // the time display and the right-side buttons. No fixed player width is right
      // (chapter titles and hidden buttons change it), so measure with and without the label.
      const key = `${player.clientWidth}:${text.length}`;
      if (key !== fitKey) {
        fitKey = key;
        hideLabel();
        const before = [timeDisplay.getBoundingClientRect().width, rightControls?.getBoundingClientRect().width ?? 0];
        timeDisplay.after(labelHost!);
        const after = [timeDisplay.getBoundingClientRect().width, rightControls?.getBoundingClientRect().width ?? 0];
        fits = after.every((w, i) => w >= before[i]! - 1);
      }
      if (!fits) {
        hideLabel();
      } else if (labelHost!.previousElementSibling !== timeDisplay) {
        timeDisplay.after(labelHost!);
      }
    },
  };
}
