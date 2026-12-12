import {
  DEFAULT_SUBTITLE_STYLE,
  loadSubtitleStyle,
  POSITION_MAX,
  saveSubtitleStyle,
  SIZE_MAX,
  SIZE_MIN,
  SUBTITLE_LOOKS,
  watchSubtitleStyle,
  type SubtitleLook,
  type SubtitleStyle,
} from '@/lib/subtitles/style';
import { loadSubtitlesEnabled, saveSubtitlesEnabled, watchSubtitlesEnabled } from '@/lib/subtitles/enabled';
import './subtitles.css';

/*
 * "Subtitles" settings in the popup: the on/off switch (off by default), then
 * the look and position. Changes apply to the open video at once.
 */

const LOOK_LABELS: Record<SubtitleLook, string> = { pace: 'Pace', classic: 'Classic', outline: 'Outline' };
const percent = (v: number) => `${Math.round(v * 100)}%`;

function el(tag: string, className = '', ...children: (Node | string)[]): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

function slider(label: string, id: string, min: number, max: number, step: number) {
  const input = document.createElement('input');
  Object.assign(input, { type: 'range', id, min: String(min), max: String(max), step: String(step) });
  input.setAttribute('aria-label', label);
  const value = document.createElement('output');
  const row = el('label', 'slider', el('span', 'slider-name', label), input, value);
  return { row, input, value };
}

export async function mountSubtitleSettings(before: Element): Promise<void> {
  let [style, on] = await Promise.all([loadSubtitleStyle(), loadSubtitlesEnabled()]);
  /** Our own writes echo back through storage; ignore them so a slider being dragged never jumps back. */
  let lastWrite = 0;

  const looks = el('div', 'segmented');
  looks.id = 'subs-look';
  looks.setAttribute('role', 'radiogroup');
  looks.setAttribute('aria-label', 'Subtitle style');
  const lookButtons = SUBTITLE_LOOKS.map((look) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = LOOK_LABELS[look];
    b.dataset.look = look;
    b.setAttribute('role', 'radio');
    b.addEventListener('click', () => void update({ ...style, look }));
    return b;
  });
  looks.append(...lookButtons);

  const size = slider('Size', 'subs-size', SIZE_MIN * 100, SIZE_MAX * 100, 10);
  const background = slider('Background', 'subs-background', 0, 100, 5);
  const position = slider('Height', 'subs-position', 0, POSITION_MAX * 100, 1);
  size.input.addEventListener('input', () => void update({ ...style, size: Number(size.input.value) / 100 }));
  background.input.addEventListener('input', () => void update({ ...style, background: Number(background.input.value) / 100 }));
  position.input.addEventListener('input', () => void update({ ...style, position: Number(position.input.value) / 100 }));

  const reset = document.createElement('button');
  Object.assign(reset, { type: 'button', className: 'link', id: 'subs-reset', textContent: 'Reset' });
  reset.addEventListener('click', () => void update(DEFAULT_SUBTITLE_STYLE));

  const toggle = document.createElement('input');
  Object.assign(toggle, { type: 'checkbox', id: 'subs-on' });
  toggle.addEventListener('change', () => {
    on = toggle.checked;
    render();
    void saveSubtitlesEnabled(on);
  });
  const about = el(
    'p',
    'muted small',
    'English subtitles, made on your computer, for videos that have no captions. Turning them on downloads a speech model (about 200 MB) from Hugging Face once. The video\'s audio never leaves your computer.',
  );
  about.id = 'subs-about';

  // The look and position settings show only while subtitles are on.
  const styleSettings = el(
    'div',
    '',
    el('div', 'group', el('div', 'subs-head', looks, reset)),
    el('div', 'group sliders', size.row, background.row, position.row),
    el('p', 'muted small', 'Changes show on the video right away. You can also drag the subtitles up or down on the video.'),
  );
  styleSettings.id = 'subs-style';

  const section = el(
    'details',
    '',
    el('summary', '', 'Subtitles'),
    el('div', 'group toggles', el('label', '', toggle, ' Subtitles for videos without captions (beta)')),
    about,
    styleSettings,
  );
  section.id = 'subtitles';
  before.before(section);

  function render(): void {
    toggle.checked = on;
    styleSettings.hidden = !on;
    for (const b of lookButtons) b.setAttribute('aria-checked', String(b.dataset.look === style.look));
    size.input.value = String(Math.round(style.size * 100));
    size.value.textContent = percent(style.size);
    background.input.value = String(Math.round(style.background * 100));
    background.value.textContent = percent(style.background);
    background.input.disabled = style.look === 'outline';
    background.row.classList.toggle('off', style.look === 'outline');
    position.input.value = String(Math.round(style.position * 100));
    position.value.textContent = style.position === 0 ? 'Default' : `+${percent(style.position)}`;
  }

  async function update(next: SubtitleStyle): Promise<void> {
    style = next;
    render();
    lastWrite = performance.now();
    await saveSubtitleStyle(next);
  }

  render();
  watchSubtitlesEnabled((next) => {
    on = next;
    render();
  });
  // Dragging the subtitles on the video changes the position while the popup is open.
  watchSubtitleStyle((next) => {
    if (performance.now() - lastWrite < 600) return;
    style = next;
    render();
  });
}
