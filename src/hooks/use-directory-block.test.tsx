// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
const Harness = ({ directoryCode, address }: { directoryCode?: 'news'; address: string }) => {
  result = useDirectoryBlock(directoryCode, address);
  return null;
};

let root: Root;

describe('useDirectoryBlock', () => {
  beforeEach(() => {
    testState.account = { id: 'account', subscriptions: [], seeditBlockedDirectories: { news: { addedAddresses: ['news-posting.bso'] } } };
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

  it('rejects when the account cannot be saved, so the caller can say so', async () => {
    testState.persist.mockRejectedValue(new Error('write failed'));
    await act(async () => root.render(createElement(Harness, { directoryCode: 'news', address: 'news-posting.bso' })));
    await expect(result.unblock()).rejects.toThrow('write failed');
  });
});
