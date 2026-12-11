import { GapBridge, positionAfterDrag, subtitleLayout, type PlayerBox, type SubtitleLayout } from './layout';
import { DEFAULT_SUBTITLE_STYLE, type SubtitleStyle } from './style';

/*
 * Subtitle overlay inside YouTube's player. Built with createElement and
 * textContent only (YouTube enforces Trusted Types). It sits above the video
 * and below YouTube's controls, centred, and lifts above the progress bar
 * while the controls show, like YouTube's own captions. Only the text itself
 * takes the mouse: drag it up or down to move the subtitles.
 */

// YouTube's caption fonts, so the text feels native.
const FONT = '"YouTube Noto", Roboto, "Arial Unicode Ms", Arial, Helvetica, Verdana, "PT Sans Caption", sans-serif';

const CSS = `
  :host {
    all: initial; position: absolute; left: 0; right: 0; bottom: var(--bottom, 16px); z-index: 45;
    display: flex; justify-content: center; pointer-events: none; contain: layout style;
  }
  .box {
    display: flex; flex-direction: column; align-items: center; gap: 0.45em;
    font-size: var(--size, 20px); max-width: min(88%, 25em);
    transform: translate3d(0, calc(-1 * var(--lift, 0px)), 0);
    transition: transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .box.dragging { transition: none; }
  .text {
    text-align: center; color: #fff; font-family: ${FONT}; font-weight: 500; font-size: 1em;
    line-height: 1.32; letter-spacing: 0.005em; text-wrap: balance; overflow-wrap: break-word;
    -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility;
    opacity: 0; transition: opacity 160ms ease-out; pointer-events: none; user-select: none;
  }
  .text.on { opacity: 1; pointer-events: auto; cursor: move; }
  .text span {
    padding: 0.1em 0.42em; border-radius: 0.28em;
    -webkit-box-decoration-break: clone; box-decoration-break: clone;
    background: rgba(12, 12, 14, var(--bg, 0.7)); text-shadow: var(--shadow, none);
    box-shadow: 0 0.06em 0.6em rgba(0, 0, 0, calc(var(--bg, 0.7) * 0.3));
    transition: box-shadow 160ms ease-out;
  }
  .text.on:hover span { box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.3), 0 0.06em 0.6em rgba(0, 0, 0, 0.3); }
  .text.dragging span { box-shadow: 0 0 0 0.08em rgba(255, 61, 61, 0.9), 0 0.06em 0.6em rgba(0, 0, 0, 0.3); }

  :host([data-look="classic"]) .text { font-weight: 400; letter-spacing: 0; }
  :host([data-look="classic"]) .text span {
    padding: 0.05em 0.32em; border-radius: 0; background: rgba(8, 8, 8, var(--bg, 0.75)); box-shadow: none;
  }
  :host([data-look="outline"]) .text { font-weight: 600; }
  :host([data-look="outline"]) .text span {
    padding: 0 0.1em; background: none; box-shadow: none;
    /* No box: a solid dark edge plus a soft halo keeps the letters readable on bright, busy video. */
    text-shadow: 0 0 0.06em #000, 0 0 0.1em #000, 0 0 0.1em #000, 0 0.05em 0.18em rgba(0, 0, 0, 0.9), 0 0 0.4em rgba(0, 0, 0, 0.5);
  }

  .status {
    display: inline-flex; align-items: center; gap: 0.5em;
    font: 500 max(11px, calc(var(--size, 20px) * 0.55))/1 ${FONT}; color: rgba(255, 255, 255, 0.92);
    background: rgba(12, 12, 14, 0.72); padding: 0.55em 0.85em 0.55em 0.7em; border-radius: 999px;
  }
  .status::before {
    content: ''; width: 0.5em; height: 0.5em; border-radius: 50%; background: #ff3d3d;
    animation: pace-pulse 1.6s ease-in-out infinite;
  }
  @keyframes pace-pulse { 50% { opacity: 0.35; } }
  [hidden] { display: none !important; }
  @media (prefers-reduced-motion: reduce) {
    .box, .text, .text span { transition: none; }
    .status::before { animation: none; }
  }
`;

/** Low box opacity: give the letters a stronger edge so they stay readable on bright video. */
export function adaptiveShadow(background: number): string {
  if (background >= 0.5) return '0 1px 1px rgba(0, 0, 0, 0.35)';
  const a = (0.45 + (0.5 - background)).toFixed(2);
  return `0 0 0.08em rgba(0, 0, 0, ${a}), 0 0.04em 0.16em rgba(0, 0, 0, ${a})`;
}

/** YouTube's usual height from the player's bottom to the top of the progress bar (measured: 62 px). */
const CONTROLS_FALLBACK_PX = 62;

/**
 * Height from the player's bottom to the top of the progress bar, from layout
 * offsets (not affected by YouTube's fade). null while it cannot be right,
 * e.g. while YouTube is still laying out the page.
 */
export function controlsHeight(player: HTMLElement): number | null {
  const bar = player.querySelector<HTMLElement>('.ytp-progress-bar-container') ?? player.querySelector<HTMLElement>('.ytp-chrome-bottom');
  let top = 0;
  let el: HTMLElement | null = bar;
  while (el && el !== player) {
    top += el.offsetTop;
    el = el.offsetParent as HTMLElement | null;
  }
  if (!bar || el !== player) return null;
  const h = player.clientHeight - top;
  return h > 0 && h <= player.clientHeight * 0.4 ? h : null;
}

export function createSubtitleOverlay(initial: SubtitleStyle = DEFAULT_SUBTITLE_STYLE, onMove?: (position: number) => void) {
  const host = document.createElement('pace-subtitles');
  const root = host.attachShadow({ mode: 'open' });
  const css = document.createElement('style');
  css.textContent = CSS;
  const box = document.createElement('div');
  box.className = 'box';
  const status = document.createElement('div');
  status.className = 'status';
  status.hidden = true;
  const text = document.createElement('div');
  text.className = 'text';
  const line = document.createElement('span');
  text.append(line);
  box.append(status, text);
  root.append(css, box);

  let style = initial;
  let player: HTMLElement | null = null;
  let size = { width: 0, height: 0 };
  const resize = new ResizeObserver(([entry]) => {
    if (entry) size = { width: entry.contentRect.width, height: entry.contentRect.height };
  });
  let measuredKey = '';
  let controls = CONTROLS_FALLBACK_PX;
  let wasShown = false;
  let current: SubtitleLayout | null = null;
  let appliedKey = '';

  const bridge = new GapBridge();
  let shownText: string | null = null;
  let shownStatus: string | null = null;
  let clearTimer: ReturnType<typeof setTimeout> | undefined;
  let drag: { id: number; y: number; start: number; moved: boolean } | null = null;

  function apply(layout: SubtitleLayout): void {
    current = layout;
    const key = `${layout.fontPx}:${layout.bottomPx}:${layout.liftPx}`;
    if (key === appliedKey) return;
    appliedKey = key;
    host.style.setProperty('--size', `${layout.fontPx}px`);
    host.style.setProperty('--bottom', `${layout.bottomPx}px`);
    host.style.setProperty('--lift', `${layout.liftPx}px`);
  }

  function setStyleVars(): void {
    host.dataset.look = style.look;
    host.style.setProperty('--bg', String(style.background));
    host.style.setProperty('--shadow', adaptiveShadow(style.background));
  }
  setStyleVars();

  function playerBox(p: HTMLElement): PlayerBox {
    return {
      width: size.width || p.clientWidth,
      height: size.height || p.clientHeight,
      controlsShown: !p.classList.contains('ytp-autohide'),
      controlsHeight: controls,
    };
  }

  // Drag the text to move the subtitles up or down. YouTube must not see these clicks (play/pause, fullscreen).
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick']) {
    text.addEventListener(type, (e) => e.stopPropagation());
  }
  text.addEventListener('pointerdown', (e) => {
    if (!player || !current || e.button !== 0 || !text.classList.contains('on')) return;
    e.preventDefault();
    text.setPointerCapture(e.pointerId);
    const p = playerBox(player);
    // Start from where the text is on screen now (it may be lifted above the controls).
    const atZero = subtitleLayout(p, { ...style, position: 0 }).bottomPx;
    const start = positionAfterDrag(0, current.bottomPx + current.liftPx - atZero, p.height);
    drag = { id: e.pointerId, y: e.clientY, start, moved: false };
    box.classList.add('dragging');
    text.classList.add('dragging');
  });
  text.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id || !player) return;
    const dy = drag.y - e.clientY;
    if (Math.abs(dy) > 3) drag.moved = true;
    style = { ...style, position: positionAfterDrag(drag.start, dy, playerBox(player).height) };
    apply(subtitleLayout({ ...playerBox(player), controlsShown: false }, style));
  });
  const endDrag = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const moved = drag.moved;
    drag = null;
    box.classList.remove('dragging');
    text.classList.remove('dragging');
    if (moved) onMove?.(style.position);
  };
  text.addEventListener('pointerup', endDrag);
  text.addEventListener('pointercancel', endDrag);

  return {
    host,
    /** Places the overlay in the player and sizes it; call each frame (cheap when nothing changed). */
    layout(p: HTMLElement): void {
      if (p !== player) {
        if (player) resize.unobserve(player);
        player = p;
        size = { width: 0, height: 0 };
        measuredKey = '';
        resize.observe(p);
      }
      if (host.parentElement !== p) p.append(host);
      if (drag) return; // the pointer owns the position while dragging
      const b = playerBox(p);
      // The control bar changes height in fullscreen and big mode. Measure it when the player changes
      // and each time the controls appear; keep the last good value when a measurement is not possible.
      const key = `${Math.round(b.width)}x${Math.round(b.height)}:${p.classList.contains('ytp-fullscreen')}:${p.classList.contains('ytp-big-mode')}`;
      if (key !== measuredKey || (b.controlsShown && !wasShown)) {
        const h = controlsHeight(p);
        if (h !== null) {
          controls = h;
          measuredKey = key;
        }
      }
      wasShown = b.controlsShown;
      apply(subtitleLayout({ ...b, controlsHeight: controls }, style));
    },
    setStyle(next: SubtitleStyle): void {
      if (drag) return;
      style = next;
      setStyleVars();
      appliedKey = '';
      if (player) this.layout(player);
    },
    /** Called each frame with the line to show (null = none). Short gaps are bridged; the box fades in and out. */
    setText(value: string | null, now = performance.now()): void {
      const next = bridge.next(value, now);
      if (next === shownText) return;
      shownText = next;
      clearTimeout(clearTimer);
      if (next) {
        line.textContent = next; // a new line replaces the old one at once, as on YouTube
        text.classList.add('on');
      } else {
        text.classList.remove('on');
        // Keep the old words while they fade out.
        clearTimer = setTimeout(() => {
          if (!shownText) line.textContent = '';
        }, 200);
      }
    },
    /** After a seek: no held line. */
    clearText(): void {
      bridge.clear();
      this.setText(null);
    },
    setStatus(value: string | null): void {
      if (value === shownStatus) return;
      shownStatus = value;
      status.textContent = value ?? '';
      status.hidden = !value;
    },
    remove(): void {
      if (player) resize.unobserve(player);
      player = null;
      host.remove();
      bridge.clear();
      shownText = shownStatus = null;
      line.textContent = '';
      text.classList.remove('on');
      appliedKey = measuredKey = '';
    },
  };
}
