import type { ControllerUi } from './controller';
import { languageName } from './language';
import type { Decision, Reason, VideoContext } from './rules';
import { formatSpeed } from './settings';

/*
 * On-player toast. YouTube enforces Trusted Types, so no innerHTML:
 * every node is built with createElement / textContent.
 * Shadow DOM keeps YouTube's CSS out and ours in.
 */

const SUGGEST_SPEEDS = [1.25, 1.5, 2];
const SUGGEST_HIDE_MS = 8000;
const APPLIED_HIDE_MS = 2500;
const REMEMBER_HIDE_MS = 12_000;

const REASON_TEXT: Record<Reason, string> = {
  channel: 'channel setting',
  live: 'live stream',
  shorts: 'Short',
  music: 'music',
  'short-clip': 'short video',
  language: 'other language',
  category: 'category setting',
  default: 'your default',
};
const APPLIED_WITH_ACTION_HIDE_MS = 8000;

const CSS = `
  :host { all: initial; }
  .toast {
    position: absolute; top: 16px; left: 16px; z-index: 70;
    display: flex; align-items: center; gap: 6px;
    padding: 6px 8px 6px 12px; border-radius: 10px;
    background: rgba(15, 15, 15, 0.86); color: #fff;
    font: 500 13px/1.2 "YouTube Sans", Roboto, Arial, sans-serif;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
    animation: in 160ms ease-out;
  }
  .label { margin-right: 4px; opacity: 0.85; }
  .muted { opacity: 0.6; font-weight: 400; }
  .name { max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: inline-block; vertical-align: bottom; }
  button {
    font: inherit; color: inherit; cursor: pointer;
    border: 1px solid rgba(255, 255, 255, 0.25); background: transparent;
    border-radius: 6px; padding: 4px 8px;
  }
  button:hover, button:focus-visible { background: rgba(255, 255, 255, 0.16); outline: none; }
  button.primary { background: #fff; color: #0f0f0f; border-color: #fff; }
  button.close { border: none; padding: 4px 6px; opacity: 0.7; }
  @keyframes in { from { opacity: 0; transform: translateY(-4px); } }
`;

export interface ToastUi extends ControllerUi {
  /** Smart remember: "Always 1.25× for <channel>?" */
  offerRemember(player: HTMLElement, channelName: string, speed: number, onRemember: () => void, onDismiss: () => void): void;
}

export function createToastUi(options: { onAddLanguage(language: string): void }): ToastUi {
  let hostEl: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function hide(): void {
    clearTimeout(timer);
    hostEl?.remove();
    hostEl = null;
  }

  function mount(player: HTMLElement, hideAfterMs: number): HTMLDivElement {
    hide();
    hostEl = document.createElement('pace-toast');
    const root = hostEl.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    const box = document.createElement('div');
    box.className = 'toast';
    box.setAttribute('role', 'status');
    // Keep clicks off the player (a click there toggles play/pause).
    for (const type of ['click', 'mousedown', 'dblclick'] as const) {
      box.addEventListener(type, (e) => e.stopPropagation());
    }
    root.append(style, box);
    player.append(hostEl);
    timer = setTimeout(hide, hideAfterMs);
    return box;
  }

  function text(className: string, value: string): HTMLSpanElement {
    const span = document.createElement('span');
    span.className = className;
    span.textContent = value;
    return span;
  }

  function button(label: string, className: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
  }

  return {
    hide,

    suggest(player, decision: Decision, onPick) {
      const box = mount(player, SUGGEST_HIDE_MS);
      box.append(text('label', 'Play at'));
      const speeds = SUGGEST_SPEEDS.includes(decision.speed)
        ? SUGGEST_SPEEDS
        : [...SUGGEST_SPEEDS, decision.speed].sort((a, b) => a - b);
      for (const speed of speeds) {
        box.append(
          button(formatSpeed(speed), speed === decision.speed ? 'primary' : '', () => {
            onPick(speed);
            hide();
          }),
        );
      }
      const close = button('✕', 'close', hide);
      close.setAttribute('aria-label', 'Dismiss');
      box.append(close);
    },

    offerRemember(player, channelName, speed, onRemember, onDismiss) {
      const box = mount(player, REMEMBER_HIDE_MS);
      const label = text('label', '');
      label.append('Always ', text('', formatSpeed(speed)), ' for ', text('name', channelName), '?');
      box.append(
        label,
        button('Remember', 'primary', () => {
          onRemember();
          const done = mount(player, APPLIED_HIDE_MS);
          done.append(text('', `Saved. ${channelName} plays at ${formatSpeed(speed)}`));
        }),
      );
      const close = button('✕', 'close', () => {
        onDismiss();
        hide();
      });
      close.setAttribute('aria-label', "Don't ask again for this channel");
      close.title = "Don't ask again for this channel";
      box.append(close);
    },

    applied(player, decision: Decision, ctx: VideoContext) {
      if (decision.reason === 'language' && ctx.language) {
        // Explain the cap and offer the one-click fix right where it happened.
        const language = ctx.language;
        const name = languageName(language);
        const box = mount(player, APPLIED_WITH_ACTION_HIDE_MS);
        box.append(
          text('', formatSpeed(decision.speed)),
          text('muted', `· ${name} isn't one of your languages`),
          button(`I understand ${name}`, 'primary', () => {
            options.onAddLanguage(language);
            hide();
          }),
        );
        return;
      }
      const label = decision.reason === 'category' && ctx.category ? `${ctx.category} setting` : REASON_TEXT[decision.reason];
      const box = mount(player, APPLIED_HIDE_MS);
      box.append(text('', formatSpeed(decision.speed)), text('muted', `· ${label}`));
    },
  };
}
