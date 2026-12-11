import { browser } from 'wxt/browser';
import type { PopupContext, PopupRequest, PopupResponse } from '@/lib/messages';
import { languageName, userLanguages, primaryLanguage } from '@/lib/language';
import type { Decision, VideoContext } from '@/lib/rules';
import { CATEGORIES, formatSpeed, SPEEDS, type Mode, type Settings } from '@/lib/settings';
import { equivalence, formatDuration, lastSevenDays, savedInMonth, totalSaved } from '@/lib/stats';
import { loadSettings, loadStats, saveSettings, watchSettings } from '@/lib/storage';

function reasonText(decision: Decision, ctx: VideoContext): string {
  switch (decision.reason) {
    case 'channel':
      return 'channel speed';
    case 'live':
      return 'live stream';
    case 'shorts':
      return 'Short';
    case 'music':
      return 'music';
    case 'short-clip':
      return `under ${settings.shortClipMinutes} min`;
    case 'language':
      return ctx.language ? `${languageName(ctx.language)} · other language` : 'other language';
    case 'category':
      return `${ctx.category} speed`;
    default:
      return 'your default';
  }
}
const CONTEXT_POLL_MS = 1000;
const same = (a: number, b: number) => Math.abs(a - b) < 0.001;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

let settings: Settings;
let context: PopupContext | null = null;
let tabId: number | undefined;

function chip(label: string, checked: boolean, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('role', 'radio');
  b.setAttribute('aria-checked', String(checked));
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

async function update(change: (s: Settings) => Settings): Promise<void> {
  settings = change(structuredClone(settings));
  render();
  await saveSettings(settings);
}

function setCategorySpeed(category: string, speed: number | null): Promise<void> {
  return update((s) => {
    const speeds = { ...s.categorySpeeds };
    if (speed === null) delete speeds[category];
    else speeds[category] = speed;
    return { ...s, categorySpeeds: speeds };
  });
}

function setOverride(channelId: string, name: string, speed: number | null): Promise<void> {
  return update((s) => {
    const overrides = { ...s.channelOverrides };
    if (speed === null) delete overrides[channelId];
    else overrides[channelId] = { name, speed };
    return { ...s, channelOverrides: overrides };
  });
}

async function setRate(rate: number): Promise<void> {
  if (tabId === undefined || !context) return;
  context = { ...context, rate };
  const ctx = context.ctx;
  // While "Always" is on, the chips edit the channel speed too.
  if (ctx.channelId && settings.channelOverrides[ctx.channelId]) {
    await setOverride(ctx.channelId, ctx.channelName ?? ctx.channelId, rate);
  } else {
    render();
  }
  const request: PopupRequest = { type: 'set-rate', rate };
  await browser.tabs.sendMessage(tabId, request).catch(() => undefined);
}

function render(): void {
  for (const b of $('mode').querySelectorAll<HTMLButtonElement>('button')) {
    b.setAttribute('aria-checked', String(b.dataset.mode === settings.mode));
  }
  renderNow();
  renderSettings();
}

function renderNow(): void {
  const ctx = context?.ctx;
  $('now').hidden = !ctx;
  $('empty').hidden = !!ctx;
  if (!ctx || !context) return;

  const rate = context.rate ?? context.decision.speed;
  const override = ctx.channelId ? settings.channelOverrides[ctx.channelId] : undefined;
  const name = ctx.channelName ?? 'This channel';
  $('now-channel').textContent = name;
  $('now-speed').textContent = formatSpeed(rate);
  $('now-reason').textContent = same(rate, context.decision.speed) ? reasonText(context.decision, ctx) : 'set by you';
  // What Pace knows about this video, so its choice is never a mystery.
  const meta: string[] = [];
  if (ctx.isLive) meta.push('Live');
  else if (ctx.isShort) meta.push('Short');
  if (ctx.isMusic) meta.push('Music');
  else if (ctx.category) meta.push(ctx.category);
  if (ctx.durationSec) meta.push(`${Math.max(1, Math.round(ctx.durationSec / 60))} min`);
  if (ctx.language) meta.push(languageName(ctx.language));
  $('now-meta').textContent = meta.join(' · ');

  $('now-chips').replaceChildren(...SPEEDS.map((s) => chip(formatSpeed(s), same(s, rate), () => void setRate(s))));

  const always = $<HTMLInputElement>('now-always');
  always.parentElement!.hidden = !ctx.channelId || ctx.isLive;
  always.checked = !!override;
  $('now-always-label').textContent = `Always ${formatSpeed(override?.speed ?? rate)} for ${name}`;

  const category = ctx.category;
  const categoryEditable = !!category && !ctx.isMusic && (CATEGORIES as readonly string[]).includes(category);
  $('now-category-row').hidden = !categoryEditable || ctx.isLive;
  if (categoryEditable) {
    const categorySpeed = settings.categorySpeeds[category];
    $<HTMLInputElement>('now-category').checked = categorySpeed !== undefined;
    $('now-category-label').textContent = `Always ${formatSpeed(categorySpeed ?? rate)} for ${category} videos`;
  }

  const showLanguage = context.decision.reason === 'language' && !!ctx.language;
  $('now-language').hidden = !showLanguage;
  if (showLanguage) {
    const lname = languageName(ctx.language!);
    $('now-language-text').textContent = `Capped because ${lname} isn't one of your languages.`;
    $('now-language-add').textContent = `I understand ${lname}`;
  }
}

function renderSettings(): void {
  $('default-speed').replaceChildren(
    ...SPEEDS.map((speed) =>
      chip(formatSpeed(speed), same(speed, settings.defaultSpeed), () =>
        update((s) => ({ ...s, defaultSpeed: speed })),
      ),
    ),
  );
  $<HTMLInputElement>('music').checked = settings.musicAt1x;
  $<HTMLInputElement>('shorts').checked = settings.shortsAt1x;
  $<HTMLInputElement>('pill').checked = settings.showPill;
  $<HTMLInputElement>('remaining').checked = settings.showRemaining;
  $<HTMLSelectElement>('short-clip').value = String(settings.shortClipMinutes);
  $<HTMLSelectElement>('language-cap').value = settings.otherLanguageSpeed === null ? 'off' : String(settings.otherLanguageSpeed);

  const browserLangs = [...userLanguages(navigator.languages, [])];
  $('languages').replaceChildren(
    ...browserLangs.map((code) => {
      const span = document.createElement('span');
      span.className = 'lang fixed';
      span.textContent = languageName(code);
      span.title = 'From your browser languages';
      return span;
    }),
    ...settings.extraLanguages
      .filter((code) => !browserLangs.includes(code))
      .map((code) => {
        const span = document.createElement('span');
        span.className = 'lang';
        span.textContent = languageName(code);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = '✕';
        remove.setAttribute('aria-label', `Remove ${languageName(code)}`);
        remove.addEventListener('click', () =>
          update((s) => ({ ...s, extraLanguages: s.extraLanguages.filter((l) => l !== code) })),
        );
        span.append(remove);
        return span;
      }),
  );

  $('category-list').replaceChildren(
    ...CATEGORIES.map((category) => {
      const label = document.createElement('label');
      label.append(category);
      const select = document.createElement('select');
      select.setAttribute('aria-label', `Speed for ${category}`);
      for (const value of ['default', ...SPEEDS.map(String)]) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = value === 'default' ? 'Default' : formatSpeed(Number(value));
        select.append(option);
      }
      const current = settings.categorySpeeds[category];
      select.value = current === undefined ? 'default' : String(current);
      select.addEventListener('change', () =>
        void setCategorySpeed(category, select.value === 'default' ? null : Number(select.value)),
      );
      label.append(select);
      return label;
    }),
  );

  const entries = Object.entries(settings.channelOverrides).sort((a, b) => a[1].name.localeCompare(b[1].name));
  $('overrides').hidden = entries.length === 0;
  $('override-list').replaceChildren(
    ...entries.map(([id, o]) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = o.name;
      const speed = document.createElement('span');
      speed.className = 'speed';
      speed.textContent = formatSpeed(o.speed);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '✕';
      remove.setAttribute('aria-label', `Remove speed for ${o.name}`);
      remove.addEventListener('click', () => void setOverride(id, o.name, null));
      li.append(name, speed, remove);
      return li;
    }),
  );
}

async function renderStats(): Promise<void> {
  const stats = await loadStats();
  const now = new Date();
  const week = lastSevenDays(stats, now);
  const weekTotal = week.reduce((sum, d) => sum + d.seconds, 0);
  const max = Math.max(...week.map((d) => d.seconds), 1);

  $('week-total').textContent = formatDuration(weekTotal);
  $('bars').replaceChildren(
    ...week.map((d, i) => {
      const bar = document.createElement('div');
      bar.style.height = `${Math.round((d.seconds / max) * 100)}%`;
      if (i === week.length - 1) bar.className = 'today';
      bar.title = `${d.date.toLocaleDateString([], { weekday: 'long' })}: ${formatDuration(d.seconds)}`;
      return bar;
    }),
  );
  $('days').replaceChildren(
    ...week.map((d) => {
      const span = document.createElement('span');
      span.textContent = d.date.toLocaleDateString([], { weekday: 'narrow' });
      return span;
    }),
  );
  $('equivalence').textContent = equivalence(weekTotal) ?? (weekTotal > 0 ? '' : 'Watch at more than 1× to start saving time.');
  const month = savedInMonth(stats, now);
  const total = totalSaved(stats);
  $('totals').textContent = total > 0 ? `This month ${formatDuration(month)} · All time ${formatDuration(total)}` : '';
}

async function loadContext(): Promise<PopupContext | null> {
  if (tabId === undefined) return null;
  try {
    const request: PopupRequest = { type: 'get-context' };
    return ((await browser.tabs.sendMessage(tabId, request)) as PopupResponse) ?? null;
  } catch {
    return null; // Not a YouTube tab: no content script to answer.
  }
}

async function init(): Promise<void> {
  for (const b of $('mode').querySelectorAll<HTMLButtonElement>('button')) {
    b.addEventListener('click', () => update((s) => ({ ...s, mode: b.dataset.mode as Mode })));
  }
  const toggle = (id: string, key: 'musicAt1x' | 'shortsAt1x' | 'showPill' | 'showRemaining') =>
    $<HTMLInputElement>(id).addEventListener('change', (e) =>
      update((s) => ({ ...s, [key]: (e.target as HTMLInputElement).checked })),
    );
  toggle('music', 'musicAt1x');
  toggle('shorts', 'shortsAt1x');
  toggle('pill', 'showPill');
  toggle('remaining', 'showRemaining');
  $<HTMLSelectElement>('short-clip').addEventListener('change', (e) =>
    update((s) => ({ ...s, shortClipMinutes: Number((e.target as HTMLSelectElement).value) })),
  );
  $<HTMLSelectElement>('language-cap').addEventListener('change', (e) => {
    const value = (e.target as HTMLSelectElement).value;
    void update((s) => ({ ...s, otherLanguageSpeed: value === 'off' ? null : Number(value) }));
  });
  $<HTMLInputElement>('now-category').addEventListener('change', (e) => {
    const category = context?.ctx.category;
    if (!category || !context) return;
    const checked = (e.target as HTMLInputElement).checked;
    void setCategorySpeed(category, checked ? (context.rate ?? context.decision.speed) : null);
  });
  $('now-language-add').addEventListener('click', () => {
    const language = primaryLanguage(context?.ctx.language);
    if (language) void update((s) => ({ ...s, extraLanguages: [...new Set([...s.extraLanguages, language])] }));
  });
  $<HTMLInputElement>('now-always').addEventListener('change', (e) => {
    const ctx = context?.ctx;
    if (!ctx?.channelId || !context) return;
    const checked = (e.target as HTMLInputElement).checked;
    void setOverride(ctx.channelId, ctx.channelName ?? ctx.channelId, checked ? (context.rate ?? context.decision.speed) : null);
  });

  // `popup.html?tab=<id>` targets a given tab; used by the e2e test, which opens the popup as a page.
  const forcedTab = Number(new URLSearchParams(location.search).get('tab'));
  if (Number.isInteger(forcedTab) && forcedTab > 0) {
    tabId = forcedTab;
  } else {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    tabId = tab?.id;
  }
  [settings, context] = await Promise.all([loadSettings(), loadContext()]);
  render();
  void renderStats();
  watchSettings((next) => {
    settings = next;
    render();
  });
  // Keep speed in sync while the popup is open (e.g. the user presses ">" on the page).
  setInterval(async () => {
    const next = await loadContext();
    if (JSON.stringify(next) !== JSON.stringify(context)) {
      context = next;
      renderNow();
    }
  }, CONTEXT_POLL_MS);
}

void init();
// Experimental build only (PACE_SUBTITLES=1); the store build drops this import.
if (__PACE_SUBTITLES__) void import('./subtitles').then((m) => m.mountSubtitleSettings($('settings')));
