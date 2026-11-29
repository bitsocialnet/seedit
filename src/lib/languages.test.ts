import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getLanguageName, SUPPORTED_LANGUAGES } from './languages';

describe('getLanguageName', () => {
  it('names each language in that language', () => {
    expect(getLanguageName('de')).toBe('Deutsch');
    expect(getLanguageName('es')).toBe('Español');
    expect(getLanguageName('ja')).toBe('日本語');
  });

  it('lists exactly the languages that have translations', () => {
    expect([...SUPPORTED_LANGUAGES].sort()).toEqual(readdirSync('public/translations').sort());
  });

  it('falls back to the code for a language it does not list', () => {
    expect(getLanguageName('xx')).toBe('xx');
  });
});
