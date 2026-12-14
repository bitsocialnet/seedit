// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getNewAccountModules } from './account-preload';

describe('new account preloads', () => {
  const databases = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('indexedDB', { databases });
    document.head.innerHTML = '<base href="https://example.org/app/"><meta name="seedit-account-module" content="./assets/pkc.js">';
  });

  afterEach(() => {
    document.head.replaceChildren();
    vi.unstubAllGlobals();
    databases.mockReset();
  });

  it('resolves build URLs against the document base for a fresh browser', async () => {
    databases.mockResolvedValue([]);
    expect(await getNewAccountModules()).toEqual(['https://example.org/app/assets/pkc.js']);
  });

  it('leaves transport selection to the stored account when a database exists', async () => {
    databases.mockResolvedValue([{ name: 'existing' }]);
    expect(await getNewAccountModules()).toEqual([]);
  });

  it('skips speculative fetching when storage access is denied or unsupported', async () => {
    databases.mockRejectedValue(new Error('denied'));
    expect(await getNewAccountModules()).toEqual([]);
    vi.stubGlobal('indexedDB', {});
    expect(await getNewAccountModules()).toEqual([]);
  });

  it('does not touch storage in builds without module hints', async () => {
    document.head.replaceChildren();
    expect(await getNewAccountModules()).toEqual([]);
    expect(databases).not.toHaveBeenCalled();
  });
});
