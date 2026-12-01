import { formatSpeed, type Mode, type Settings } from '@/lib/settings';
import { loadSettings, saveSettings } from '@/lib/storage';
import { clock } from '@/lib/time';

const MORE_SPEEDS = [1.75, 2.5, 3];
const EXAMPLE_MINUTES = 20;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

let settings: Settings;

function render(): void {
  for (const b of $('speeds').querySelectorAll<HTMLButtonElement>('button')) {
    b.setAttribute('aria-checked', String(Number(b.dataset.speed) === settings.defaultSpeed));
  }
  for (const b of $('more-speeds').querySelectorAll<HTMLButtonElement>('button')) {
    b.setAttribute('aria-checked', String(Number(b.dataset.speed) === settings.defaultSpeed));
  }
  for (const b of $('modes').querySelectorAll<HTMLButtonElement>('button')) {
    b.setAttribute('aria-checked', String(b.dataset.mode === settings.mode));
  }
}

async function update(change: Partial<Settings>): Promise<void> {
  settings = { ...settings, ...change };
  render();
  await saveSettings(settings);
  $('saved-note').textContent = `Saved: ${formatSpeed(settings.defaultSpeed)}, ${settings.mode === 'auto' ? 'automatic' : 'ask each time'}.`;
}

async function init(): Promise<void> {
  settings = await loadSettings();

  for (const b of $('speeds').querySelectorAll<HTMLButtonElement>('button')) {
    const speed = Number(b.dataset.speed);
    b.querySelector('[data-example]')!.textContent = `A ${EXAMPLE_MINUTES}-min video takes ${clock((EXAMPLE_MINUTES * 60) / speed)}`;
    b.addEventListener('click', () => update({ defaultSpeed: speed }));
  }
  $('more-speeds').replaceChildren(
    ...MORE_SPEEDS.map((speed) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.dataset.speed = String(speed);
      b.textContent = formatSpeed(speed);
      b.addEventListener('click', () => update({ defaultSpeed: speed }));
      return b;
    }),
  );
  for (const b of $('modes').querySelectorAll<HTMLButtonElement>('button')) {
    b.addEventListener('click', () => update({ mode: b.dataset.mode as Mode }));
  }
  render();
}

void init();
