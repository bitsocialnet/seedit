// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SeeditDirectoryCode } from '../lib/utils/directory-codes';
import useDirectoryBlock from './use-directory-block';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  account: { id: 'account', subscriptions: [] } as Record<string, unknown>,
  persist: vi.fn(),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useAccount: () => testState.account }));
vi.mock('../lib/utils/starter-account-persistence', () => ({ persistStarterAccountUpdate: testState.persist }));

let result: ReturnType<typeof useDirectoryBlock>;
const Harness = ({ directoryCode, address }: { directoryCode?: SeeditDirectoryCode; address: string }) => {
  result = useDirectoryBlock(directoryCode, address);
  return null;
};

let root: Root;

describe('useDirectoryBlock', () => {
  beforeEach(() => {
    testState.account = {
      id: 'account',
      subscriptions: [],
      blockedAddresses: { 'news-posting.bso': true },
      seeditBlockedDirectories: { news: { addedAddresses: ['news-posting.bso'] } },
    };
    testState.persist.mockReset();
    root = createRoot(document.createElement('div'));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('names the blocked directory that blocked a community opened by its address', async () => {
    await act(async () => root.render(createElement(Harness, { address: 'news-posting.bso' })));
    expect(result.directoryCode).toBe('news');
    expect(result.blocked).toBe(true);
  });

  it('names no directory for a community opened by its address that no directory blocked', async () => {
    await act(async () => root.render(createElement(Harness, { address: 'other.bso' })));
    expect(result.directoryCode).toBeUndefined();
    expect(result.blocked).toBe(false);
  });

  it("names the blocked directory that blocked the community over the route's directory that did not", async () => {
    await act(async () => root.render(createElement(Harness, { directoryCode: 'funny', address: 'news-posting.bso' })));
    expect(result.directoryCode).toBe('news');
    expect(result.blocked).toBe(true);
  });

  it('rejects while there is no account to save to', async () => {
    testState.account = undefined as unknown as Record<string, unknown>;
    await act(async () => root.render(createElement(Harness, { directoryCode: 'news', address: 'news-posting.bso' })));
    await expect(result.block()).rejects.toThrow();
    expect(testState.persist).not.toHaveBeenCalled();
  });

  it('rejects when the account cannot be saved, so the caller can say so', async () => {
    testState.persist.mockRejectedValue(new Error('write failed'));
    await act(async () => root.render(createElement(Harness, { directoryCode: 'news', address: 'news-posting.bso' })));
    await expect(result.unblock()).rejects.toThrow('write failed');
  });
});
