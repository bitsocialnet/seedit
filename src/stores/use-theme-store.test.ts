// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const loadStore = async () => (await import('./use-theme-store')).default;

const mockSystemTheme = (initialDark: boolean) => {
  const media = new EventTarget();
  const query = Object.assign(media, { matches: initialDark });
  vi.stubGlobal('matchMedia', (queryString: string) => {
    expect(queryString).toBe('(prefers-color-scheme: dark)');
    return query;
  });

  return (matches: boolean) => {
    query.matches = matches;
    const event = Object.assign(new Event('change'), { matches });
    query.dispatchEvent(event);
  };
};

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useThemeStore', () => {
  it('follows the system at startup and on changes without saving a choice', async () => {
    const changeSystemTheme = mockSystemTheme(true);
    const store = await loadStore();
    expect(store.getState().theme).toBe('dark');

    changeSystemTheme(false);
    expect(store.getState().theme).toBe('light');
    expect(localStorage.getItem('theme')).toBeNull();
  });

  it.each(['light', 'dark'])('preserves an existing %s choice when the system changes', async (theme) => {
    const changeSystemTheme = mockSystemTheme(theme === 'light');
    localStorage.setItem('theme', theme);
    const store = await loadStore();
    expect(store.getState().theme).toBe(theme);

    changeSystemTheme(theme === 'dark');
    changeSystemTheme(theme === 'light');
    expect(store.getState().theme).toBe(theme);
    expect(localStorage.getItem('theme')).toBe(theme);
  });

  it('saves a new choice and uses it for subsequent system changes', async () => {
    const changeSystemTheme = mockSystemTheme(false);
    const store = await loadStore();
    store.getState().setTheme('dark');

    changeSystemTheme(true);
    changeSystemTheme(false);
    expect(store.getState().theme).toBe('dark');
    expect(localStorage.getItem('theme')).toBe('dark');
  });
});
