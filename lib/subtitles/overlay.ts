/*
 * Subtitle overlay inside YouTube's player. Built with createElement and
 * textContent only (YouTube enforces Trusted Types). Clicks pass through.
 * It sits above the video and below YouTube's controls, and moves up while
 * the control bar is visible, like YouTube's own captions.
 */

export interface SubtitleStyle {
  /** Text size relative to the default (1 = about 4.2% of the player height). */
  scale: number;
  /** Opacity of the box behind the text, 0–1. */
  background: number;
}

export const DEFAULT_STYLE: SubtitleStyle = { scale: 1, background: 0.75 };

const CSS = `
  :host {
    all: initial; position: absolute; left: 0; right: 0; bottom: var(--bottom, 24px);
    z-index: 45; display: flex; flex-direction: column; align-items: center; gap: 6px;
    pointer-events: none; transition: bottom 0.2s ease;
  }
  .text {
    max-width: 82%; text-align: center; color: #fff;
    font: 500 var(--size, 22px)/1.4 "YouTube Noto", Roboto, Arial, sans-serif;
  }
  .text span {
    background: rgba(8, 8, 8, var(--bg, 0.75)); padding: 0.08em 0.4em; border-radius: 4px;
    -webkit-box-decoration-break: clone; box-decoration-break: clone;
  }
  .status {
    font: 500 12px/1 Roboto, Arial, sans-serif; color: rgba(255, 255, 255, 0.9);
    background: rgba(8, 8, 8, 0.6); padding: 5px 9px; border-radius: 999px;
  }
  [hidden] { display: none; }
`;

export function createSubtitleOverlay(style: SubtitleStyle = DEFAULT_STYLE) {
  const host = document.createElement('pace-subtitles');
  const root = host.attachShadow({ mode: 'open' });
  const css = document.createElement('style');
  css.textContent = CSS;
  const status = document.createElement('div');
  status.className = 'status';
  status.hidden = true;
  const text = document.createElement('div');
  text.className = 'text';
  const line = document.createElement('span');
  text.append(line);
  text.hidden = true;
  root.append(css, status, text);
  host.style.setProperty('--bg', String(style.background));

  let shownText: string | null = null;
  let shownStatus: string | null = null;
  let lastLayout = '';

  return {
    host,
    /** Places the overlay in the player and sizes it; call each frame (cheap when nothing changed). */
    layout(player: HTMLElement): void {
      if (host.parentElement !== player) player.append(host);
      const controlsShown = !player.classList.contains('ytp-autohide');
      const size = Math.round(Math.min(42, Math.max(14, player.clientHeight * 0.042 * style.scale)));
      const key = `${controlsShown}:${size}`;
      if (key === lastLayout) return;
      lastLayout = key;
      host.style.setProperty('--size', `${size}px`);
      host.style.setProperty('--bottom', controlsShown ? '64px' : '24px');
    },
    setText(value: string | null): void {
      if (value === shownText) return;
      shownText = value;
      line.textContent = value ?? '';
      text.hidden = !value;
    },
    setStatus(value: string | null): void {
      if (value === shownStatus) return;
      shownStatus = value;
      status.textContent = value ?? '';
      status.hidden = !value;
    },
    remove(): void {
      host.remove();
      shownText = shownStatus = null;
      lastLayout = '';
    },
  };
}
