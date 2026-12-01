import { describe, expect, it } from 'vitest';
import { languageName, primaryLanguage, userLanguages } from '@/lib/language';

describe('language helpers', () => {
  it('extracts the primary subtag', () => {
    expect(primaryLanguage('en-US')).toBe('en');
    expect(primaryLanguage('pt_BR')).toBe('pt');
    expect(primaryLanguage('HI')).toBe('hi');
    expect(primaryLanguage('')).toBeNull();
    expect(primaryLanguage('x')).toBeNull();
    expect(primaryLanguage(undefined)).toBeNull();
  });

  it('combines browser languages with added ones', () => {
    expect([...userLanguages(['en-US', 'en-GB', 'fr'], ['hi'])].sort()).toEqual(['en', 'fr', 'hi']);
  });

  it('names languages, falling back to the code', () => {
    expect(languageName('hi', 'en')).toBe('Hindi');
    expect(languageName('zz-invalid-!!', 'en')).toBe('zz-invalid-!!');
  });
});
