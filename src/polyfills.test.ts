import { afterEach, expect, it, vi } from 'vitest';

vi.mock('process', () => ({ default: { env: {} } }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('refuses to start without secure randomness instead of installing a fallback', async () => {
  const crypto = {};
  vi.stubGlobal('window', { crypto, fetch });
  await expect(import('./polyfills.js')).rejects.toThrow('crypto.getRandomValues is required');
  expect(crypto).not.toHaveProperty('getRandomValues');
});

it('keeps the browser random source intact', async () => {
  const getRandomValues = vi.fn();
  const crypto = { getRandomValues };
  vi.stubGlobal('window', { crypto, fetch });
  await import('./polyfills.js');
  expect(window.crypto).toBe(crypto);
  expect(window.crypto.getRandomValues).toBe(getRandomValues);
});
