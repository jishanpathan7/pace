/** "en-US" → "en". Returns null for anything that isn't a language tag. */
export function primaryLanguage(tag: unknown): string | null {
  if (typeof tag !== 'string') return null;
  const primary = tag.trim().toLowerCase().split(/[-_]/)[0] ?? '';
  return /^[a-z]{2,3}$/.test(primary) ? primary : null;
}

/** Languages the user understands: browser languages plus ones they added. */
export function userLanguages(browserLanguages: readonly string[], extra: readonly string[]): Set<string> {
  const out = new Set<string>(extra);
  for (const tag of browserLanguages) {
    const p = primaryLanguage(tag);
    if (p) out.add(p);
  }
  return out;
}

/** "hi" → "Hindi" in the user's UI language; the code itself if the browser can't name it. */
export function languageName(code: string, displayLocale?: string): string {
  try {
    return new Intl.DisplayNames(displayLocale ? [displayLocale] : undefined, { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}
