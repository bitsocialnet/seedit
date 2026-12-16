// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StarterAccount } from '../../lib/utils/starter-account';
import DirectoryBlockReconciler from './directory-block-reconciler';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  account: undefined as StarterAccount | undefined,
  winners: {} as Record<string, string>,
  persisted: [] as StarterAccount[],
  requestedCodes: [] as string[],
  failures: 0,
  loading: false,
  error: null as Error | null,
  // runs as a save starts, standing in for an account change the save then rebases onto
  beforeSave: undefined as (() => void) | undefined,
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useAccount: () => testState.account }));
vi.mock('../../hooks/use-directory-list', () => ({
  useDirectoryList: (code: string) => {
    testState.requestedCodes.push(code);
    const address = testState.winners[code];
    return { list: address ? { revision: 1, communities: [{ address, rank: 1 }] } : null, loading: testState.loading, error: testState.error };
  },
}));
vi.mock('../../lib/utils/directory-list-utils', () => ({ pickDirectoryWinner: (communities: { address: string }[]) => communities[0] }));
vi.mock('../../lib/utils/starter-account-persistence', () => ({
  persistStarterAccountUpdate: vi.fn(async (_id: string, compute: (account: StarterAccount) => StarterAccount) => {
    if (testState.failures > 0) {
      testState.failures -= 1;
      throw new Error('write failed');
    }
    testState.beforeSave?.();
    if (testState.account) testState.persisted.push(compute(testState.account));
  }),
}));

let container: HTMLDivElement;
let root: Root;

describe('DirectoryBlockReconciler', () => {
  beforeEach(() => {
    testState.persisted = [];
    testState.requestedCodes = [];
    testState.failures = 0;
    testState.loading = false;
    testState.error = null;
    testState.beforeSave = undefined;
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('blocks the community that took over a blocked directory', async () => {
    testState.account = { id: 'a', blockedAddresses: { 'news-posting.bso': true }, seeditBlockedDirectories: { news: { addedAddresses: ['news-posting.bso'] } } };
    testState.winners = { news: 'news-daily.bso' };
    await act(async () => root.render(createElement(DirectoryBlockReconciler)));
    expect(testState.persisted).toHaveLength(1);
    expect(testState.persisted[0].blockedAddresses).toEqual({ 'news-posting.bso': true, 'news-daily.bso': true });
  });

  it('tries a failed save again later', async () => {
    vi.useFakeTimers();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      testState.account = { id: 'a', seeditBlockedDirectories: { news: { addedAddresses: [] } } };
      testState.winners = { news: 'news-daily.bso' };
      testState.failures = 1;
      await act(async () => root.render(createElement(DirectoryBlockReconciler)));
      expect(testState.persisted).toHaveLength(0);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(testState.persisted).toHaveLength(1);
      expect(testState.persisted[0].blockedAddresses).toEqual({ 'news-daily.bso': true });
    } finally {
      vi.useRealTimers();
      consoleError.mockRestore();
    }
  });

  it('waits for the current list, as the cached or bundled one may name a former winner', async () => {
    testState.account = { id: 'a', seeditBlockedDirectories: { news: { addedAddresses: [] } } };
    testState.winners = { news: 'news-daily.bso' };
    testState.loading = true;
    await act(async () => root.render(createElement(DirectoryBlockReconciler)));
    expect(testState.persisted).toHaveLength(0);
  });

  it('forgets an address the account unblocked while the current list still loads', async () => {
    testState.account = { id: 'a', blockedAddresses: {}, seeditBlockedDirectories: { news: { addedAddresses: ['news-posting.bso'] } } };
    testState.winners = { news: 'news-daily.bso' };
    testState.loading = true;
    await act(async () => root.render(createElement(DirectoryBlockReconciler)));
    expect(testState.persisted).toHaveLength(1);
    expect(testState.persisted[0].seeditBlockedDirectories).toEqual({ news: { addedAddresses: [] } });
    expect(testState.persisted[0].blockedAddresses).toEqual({});
  });

  it('forgets an address seen unblocked even when it is blocked again before the save lands', async () => {
    testState.account = { id: 'a', blockedAddresses: {}, seeditBlockedDirectories: { news: { addedAddresses: ['news-posting.bso'] } } };
    testState.winners = {};
    testState.beforeSave = () => {
      testState.account = { ...testState.account!, blockedAddresses: { 'news-posting.bso': true } };
    };
    await act(async () => root.render(createElement(DirectoryBlockReconciler)));
    expect(testState.persisted[0].blockedAddresses).toEqual({ 'news-posting.bso': true });
    expect(testState.persisted[0].seeditBlockedDirectories).toEqual({ news: { addedAddresses: [] } });
  });

  it('writes nothing from a cached list kept because loading the current one failed', async () => {
    testState.account = { id: 'a', seeditBlockedDirectories: { news: { addedAddresses: [] } } };
    testState.winners = { news: 'news-daily.bso' };
    testState.error = new Error('offline');
    await act(async () => root.render(createElement(DirectoryBlockReconciler)));
    expect(testState.persisted).toHaveLength(0);
  });

  it('forgets a former recommendation the account unblocked on its own', async () => {
    testState.account = {
      id: 'a',
      blockedAddresses: { 'news-daily.bso': true },
      seeditBlockedDirectories: { news: { addedAddresses: ['news-posting.bso', 'news-daily.bso'] } },
    };
    testState.winners = { news: 'news-daily.bso' };
    await act(async () => root.render(createElement(DirectoryBlockReconciler)));
    expect(testState.persisted).toHaveLength(1);
    expect(testState.persisted[0].seeditBlockedDirectories).toEqual({ news: { addedAddresses: ['news-daily.bso'] } });
  });

  it('writes nothing while the recommendation is blocked already', async () => {
    testState.account = { id: 'a', blockedAddresses: { 'news-posting.bso': true }, seeditBlockedDirectories: { news: { addedAddresses: ['news-posting.bso'] } } };
    testState.winners = { news: 'news-posting.bso' };
    await act(async () => root.render(createElement(DirectoryBlockReconciler)));
    expect(testState.persisted).toHaveLength(0);
  });

  it('watches only blocked directories', async () => {
    testState.account = { id: 'a', seeditBlockedDirectories: { news: { addedAddresses: [] } } };
    testState.winners = { news: 'news-posting.bso', funny: 'funny-posting.bso' };
    await act(async () => root.render(createElement(DirectoryBlockReconciler)));
    expect([...new Set(testState.requestedCodes)]).toEqual(['news']);
  });
});
