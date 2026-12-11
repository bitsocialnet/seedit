// @vitest-environment jsdom

import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommunityLoadStatus } from '@bitsocial/bitsocial-react-hooks';
import type { AccountShape, ConnectedPeersStatRow, StatRow } from '../lib/p2p-stats';
import type { P2PRuntimeMode } from '../lib/p2p-runtime';
import useP2PStats, { type P2PStatsResult } from './use-p2p-stats';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const communitiesState = vi.hoisted(() => ({ loadStatuses: [] as Pick<CommunityLoadStatus, 'firstLoadFailed'>[] }));
const loadCommunities = vi.hoisted(() => vi.fn());

const readStats = vi.hoisted(() => vi.fn<() => Promise<StatRow[]>>());
vi.mock(import('../lib/p2p-stats'), async (importOriginal) => ({
  ...(await importOriginal()),
  createP2PStatsReader: (signal: AbortSignal, publish: (rows: StatRow[], timestamp: number) => void) => async () => {
    const rows = await readStats();
    if (!signal.aborted) publish(rows, Date.now());
  },
}));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useCommunities: (options: unknown) => {
    loadCommunities(options);
    return { communityLoadStatuses: communitiesState.loadStatuses };
  },
}));

const committedStats = vi.fn<(stats: P2PStatsResult) => void>();

function StatsOutput({ stats }: { stats: P2PStatsResult }) {
  useLayoutEffect(() => {
    committedStats(stats);
  });
  return <output>{JSON.stringify(stats)}</output>;
}

function StatsHarness({ account, mode = 'browser-libp2p' }: { account?: AccountShape; mode?: P2PRuntimeMode }) {
  const stats = useP2PStats({ account, mode });
  return <StatsOutput stats={stats} />;
}

const peersRow = (connectionCount: number): ConnectedPeersStatRow => ({
  connectionCount,
  entries: [],
  name: 'Connected peers',
  peerCount: connectionCount,
  type: 'connectedPeers',
});

const getLatestStats = () => {
  const latest = committedStats.mock.lastCall?.[0];
  if (!latest) throw new Error('No committed stats');
  return latest;
};

const createPendingPoll = () => {
  let resolve!: (rows: StatRow[]) => void;
  const promise = new Promise<StatRow[]>((fulfill) => {
    resolve = fulfill;
  });
  return { promise, resolve };
};

describe('useP2PStats refresh updates', () => {
  let container: HTMLDivElement;
  let root: Root;

  const renderStats = async (props: { account?: AccountShape; mode?: P2PRuntimeMode } = {}) => {
    await act(async () => root.render(<StatsHarness {...props} />));
  };

  const refreshStats = async () => {
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    readStats.mockReset();
    committedStats.mockClear();
    loadCommunities.mockClear();
    communitiesState.loadStatuses = [];
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  it('skips committed consumer work for an unchanged pending refresh and publishes completed results and timestamps', async () => {
    const firstRows: StatRow[] = [{ name: 'peers', value: '1' }];
    readStats.mockResolvedValueOnce(firstRows);
    await renderStats();
    expect(getLatestStats()).toMatchObject({ loading: false, rows: firstRows, updatedAt: 1_000_000 });

    const poll = createPendingPoll();
    readStats.mockReturnValueOnce(poll.promise);
    committedStats.mockClear();
    await refreshStats();
    expect(readStats).toHaveBeenCalledTimes(2);
    expect(committedStats).not.toHaveBeenCalled();
    expect(container.textContent).toContain('"value":"1"');

    const updatedRows: StatRow[] = [{ name: 'peers', value: '2' }];
    await act(async () => poll.resolve(updatedRows));
    expect(committedStats).toHaveBeenCalledOnce();
    expect(getLatestStats()).toMatchObject({ loading: false, rows: updatedRows, updatedAt: 1_005_000 });

    readStats.mockResolvedValueOnce(updatedRows);
    await refreshStats();
    expect(getLatestStats().rows).toBe(updatedRows);
    expect(getLatestStats().updatedAt).toBe(1_010_000);
  });

  it('reports failures and clears an old error when a retry starts while retaining the last response timestamp', async () => {
    const rows: StatRow[] = [{ name: 'peers', value: '1' }];
    readStats.mockResolvedValueOnce(rows);
    await renderStats();

    readStats.mockRejectedValueOnce(new Error('offline'));
    await refreshStats();
    expect(getLatestStats()).toMatchObject({ error: 'offline', loading: false, rows, updatedAt: 1_005_000 });

    const retry = createPendingPoll();
    readStats.mockReturnValueOnce(retry.promise);
    committedStats.mockClear();
    await refreshStats();
    expect(committedStats).toHaveBeenCalledOnce();
    expect(getLatestStats()).toEqual({ connecting: false, error: undefined, loading: false, rows, updatedAt: 1_005_000 });

    await act(async () => retry.resolve(rows));
    expect(getLatestStats()).toEqual({ connecting: false, error: undefined, loading: false, rows, updatedAt: 1_010_000 });
  });

  it('still shows loading when refreshing a completed empty result', async () => {
    readStats.mockResolvedValueOnce([]);
    await renderStats();
    expect(getLatestStats().loading).toBe(false);

    const poll = createPendingPoll();
    readStats.mockReturnValueOnce(poll.promise);
    committedStats.mockClear();
    await refreshStats();
    expect(committedStats).toHaveBeenCalledOnce();
    expect(getLatestStats()).toEqual({ connecting: false, error: undefined, loading: true, rows: [], updatedAt: 1_000_000 });

    await act(async () => poll.resolve([]));
    expect(getLatestStats()).toEqual({ connecting: false, error: undefined, loading: false, rows: [], updatedAt: 1_005_000 });
  });
});

describe('useP2PStats while the browser node connects', () => {
  let container: HTMLDivElement;
  let root: Root;
  const account = { subscriptions: ['memes.bso', '12D3KooWCommunity'] };

  const render = async (props: { account?: AccountShape; mode?: P2PRuntimeMode }) => {
    await act(async () => root.render(<StatsHarness {...props} />));
  };

  beforeEach(() => {
    vi.useFakeTimers();
    readStats.mockReset();
    committedStats.mockClear();
    loadCommunities.mockClear();
    communitiesState.loadStatuses = [{ firstLoadFailed: false }, { firstLoadFailed: false }];
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  it("loads the account's communities, so a node with no peers yet reads as connecting until it has a connection", async () => {
    readStats.mockResolvedValueOnce([peersRow(0)]);
    await render({ account });
    expect(loadCommunities).toHaveBeenLastCalledWith({ communities: [{ name: 'memes.bso' }, { publicKey: '12D3KooWCommunity' }] });
    expect(getLatestStats().connecting).toBe(true);

    readStats.mockResolvedValueOnce([peersRow(2)]);
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(getLatestStats().connecting).toBe(false);
  });

  it('shows pending counters until the first peer event, including when it arrives during a read', async () => {
    const node = new EventTarget();
    const accountWithNode = { ...account, pkc: { clients: { libp2pJsClients: { default: { _helia: { libp2p: node } } } } } };
    const sent = { name: 'Data sent', value: '0 B', pendingWhileConnecting: true };
    const received = { name: 'Data received', value: '8 KB', pendingWhileConnecting: false };
    communitiesState.loadStatuses = [];
    readStats.mockResolvedValueOnce([peersRow(0), sent, received]);
    await render({ account: accountWithNode });
    expect(getLatestStats().connecting).toBe(true);
    expect(getLatestStats().rows).toContainEqual({ ...sent, value: 'Loading…' });
    expect(getLatestStats().rows).toContainEqual(received);

    const poll = createPendingPoll();
    readStats.mockReturnValueOnce(poll.promise).mockResolvedValueOnce([peersRow(1), sent, received]);
    await act(async () => vi.advanceTimersByTime(5000));
    await act(async () => {
      node.dispatchEvent(new Event('peer:connect'));
    });
    expect(readStats).toHaveBeenCalledTimes(2);
    await act(async () => poll.resolve([peersRow(0), sent, received]));
    expect(readStats).toHaveBeenCalledTimes(3);
    expect(getLatestStats()).toMatchObject({ connecting: false, rows: [peersRow(1), sent, received] });

    readStats.mockResolvedValueOnce([peersRow(0), sent, received]);
    await act(async () => vi.advanceTimersByTime(5000));
    expect(getLatestStats()).toMatchObject({ connecting: false, rows: [peersRow(0), sent, received] });
  });

  it('stops connecting after 30 seconds without a connection, as for cached communities that never report a failed load', async () => {
    const sent = { name: 'Data sent', value: '0 B', pendingWhileConnecting: true };
    readStats.mockResolvedValue([peersRow(0), sent]);
    await render({ account });
    expect(getLatestStats().connecting).toBe(true);

    await act(async () => {
      vi.advanceTimersByTime(25000);
    });
    expect(getLatestStats().connecting).toBe(true);

    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(getLatestStats().connecting).toBe(false);
    expect(getLatestStats().rows).toEqual([peersRow(0), sent]);

    await render({ account: { ...account, id: 'another-account' } });
    expect(getLatestStats().connecting).toBe(true);
  });

  it('waits for starter subscriptions but shows a confirmed empty account immediately', async () => {
    communitiesState.loadStatuses = [];
    readStats.mockResolvedValue([peersRow(0)]);
    await render({ account: { subscriptions: [] } });
    expect(getLatestStats().connecting).toBe(true);

    await render({ account: { subscriptions: [], seeditStarterSubscriptions: { knownAddresses: [] } } });
    expect(getLatestStats().connecting).toBe(false);
  });

  it('reports no peers, not connecting, once every community has failed to load', async () => {
    communitiesState.loadStatuses = [{ firstLoadFailed: true }, { firstLoadFailed: true }];
    readStats.mockResolvedValueOnce([peersRow(0)]);
    await render({ account });
    expect(getLatestStats().connecting).toBe(false);
  });

  it('loads no communities for a full node, which has its own peers', async () => {
    communitiesState.loadStatuses = [];
    readStats.mockResolvedValueOnce([peersRow(0)]);
    await render({ account, mode: 'full-node-rpc' });
    expect(loadCommunities).toHaveBeenLastCalledWith({ communities: [] });
    expect(getLatestStats().connecting).toBe(false);
  });
});
