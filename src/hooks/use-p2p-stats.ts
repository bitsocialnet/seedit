import { useEffect, useReducer, useRef } from 'react';
import { useCommunities } from '@bitsocial/bitsocial-react-hooks';
import { createP2PStatsReader, getBrowserLibp2pClient, type AccountShape, type ConnectedPeersStatRow, type StatRow } from '../lib/p2p-stats';
import type { P2PRuntimeMode } from '../lib/p2p-runtime';
import { getCommunityIdentifiers } from './use-community-identifier';

const STATS_REFRESH_MS = 5000;
// A browser node with no connection this long after the page opened is not about to get one (offline, or every libp2p
// transport blocked), so its count of none is the answer. The load statuses alone cannot tell: a community with a
// cached record never reports a failed first load, so a returning user's subscriptions would keep it connecting.
const CONNECT_TIMEOUT_MS = 30000;

type StatsState = {
  peerStartupFinished: boolean;
  error?: string;
  loading: boolean;
  rows: StatRow[];
  updatedAt?: number;
};

type StatsAction =
  | { type: 'start'; loading: boolean }
  | { type: 'peerStartupFinished' }
  | {
      type: 'loading';
    }
  | {
      rows: StatRow[];
      timestamp: number;
      type: 'loaded';
    }
  | {
      error: string;
      timestamp: number;
      type: 'failed';
    };

const statsReducer = (state: StatsState, action: StatsAction): StatsState => {
  if (action.type === 'start') return { loading: action.loading, rows: [], peerStartupFinished: false };
  if (action.type === 'peerStartupFinished') return state.peerStartupFinished ? state : { ...state, peerStartupFinished: true };
  if (action.type === 'loading') {
    const loading = state.rows.length === 0;
    if (state.error === undefined && state.loading === loading) return state;
    return { ...state, error: undefined, loading };
  }
  if (action.type === 'loaded') {
    const peerStartupFinished = state.peerStartupFinished || action.rows.some((row) => isConnectedPeersRow(row) && (row.connectionCount > 0 || row.peerCount > 0));
    return { loading: false, rows: action.rows, updatedAt: action.timestamp, peerStartupFinished };
  }
  return { ...state, error: action.error, loading: false, updatedAt: action.timestamp };
};

const getErrorMessage = (error: unknown, fallback = 'Error') => (error instanceof Error ? error.message : String(error || fallback));

const isConnectedPeersRow = (row: StatRow): row is ConnectedPeersStatRow => 'type' in row && row.type === 'connectedPeers';

const getSubscriptions = (account: AccountShape | undefined): string[] =>
  Array.isArray(account?.subscriptions) ? account.subscriptions.filter((address: unknown): address is string => typeof address === 'string') : [];

export interface UseP2PStatsOptions {
  account?: AccountShape;
  mode?: P2PRuntimeMode | null;
  rpcState?: string;
}

export interface P2PStatsResult {
  /** The browser node has no connection yet while it loads the account's communities: its peers are still to come. */
  connecting: boolean;
  error?: string;
  loading: boolean;
  rows: StatRow[];
  updatedAt?: number;
}

// Polls the P2P stats engine every STATS_REFRESH_MS and exposes
// the reducer-managed result. Refreshes once immediately, then on interval,
// aborting in-flight work and skipping dispatches after unmount or a dependency
// change so stale results never overwrite fresh state.
export const useP2PStats = ({ account, mode, rpcState }: UseP2PStatsOptions): P2PStatsResult => {
  const [statsState, dispatchStats] = useReducer(statsReducer, { loading: !!mode, rows: [], peerStartupFinished: false });
  const accountRef = useRef(account);
  accountRef.current = account;

  // pkc-js starts the browser node without peer discovery: it dials peers only to fetch content. Opened on its own,
  // as after a refresh, the stats page fetches none, so the node would stay without peers; loading the account's
  // communities, as the home feed does, connects it.
  const subscriptions = mode === 'browser-libp2p' ? getSubscriptions(account) : [];
  const communities = getCommunityIdentifiers(subscriptions);
  const { communityLoadStatuses } = useCommunities({ communities });
  // New accounts appear with an empty list before useAutoSubscribe persists their starter subscriptions.
  const awaitingStarterSubscriptions = communities.length === 0 && !account?.seeditStarterSubscriptions;
  const canConnect = awaitingStarterSubscriptions || communities.length > communityLoadStatuses.length || communityLoadStatuses.some((status) => !status.firstLoadFailed);
  const connecting = mode === 'browser-libp2p' && canConnect && !statsState.peerStartupFinished && statsState.rows.some(isConnectedPeersRow);
  const browserNode = mode === 'browser-libp2p' ? getBrowserLibp2pClient(account)?._helia?.libp2p : undefined;

  useEffect(() => {
    const abortController = new AbortController();
    const { signal } = abortController;
    const activeMode = mode;

    dispatchStats({ type: 'start', loading: !!activeMode });
    if (!activeMode) return () => abortController.abort();

    const readStats = createP2PStatsReader(signal, (rows, timestamp) => dispatchStats({ rows, timestamp, type: 'loaded' }));
    let reading = false;
    let peerArrivedDuringRead = false;
    const refreshStats = () => {
      if (reading) return;
      reading = true;
      dispatchStats({ type: 'loading' });
      void readStats(activeMode, accountRef.current, rpcState)
        .catch((error) => {
          if (!signal.aborted) dispatchStats({ error: getErrorMessage(error), timestamp: Date.now(), type: 'failed' });
        })
        .finally(() => {
          reading = false;
          if (peerArrivedDuringRead && !signal.aborted) {
            peerArrivedDuringRead = false;
            refreshStats();
          }
        });
    };

    const onFirstPeer = () => {
      if (reading) peerArrivedDuringRead = true;
      else refreshStats();
    };
    browserNode?.addEventListener?.('peer:connect', onFirstPeer, { once: true });
    const timeoutId = activeMode === 'browser-libp2p' ? window.setTimeout(() => dispatchStats({ type: 'peerStartupFinished' }), CONNECT_TIMEOUT_MS) : undefined;
    refreshStats();
    const intervalId = window.setInterval(refreshStats, STATS_REFRESH_MS);
    return () => {
      abortController.abort();
      browserNode?.removeEventListener?.('peer:connect', onFirstPeer);
      window.clearTimeout(timeoutId);
      window.clearInterval(intervalId);
    };
  }, [mode, rpcState, account?.id, account?.pkc, browserNode]);

  const rows = connecting
    ? statsState.rows.map((row) => ('pendingWhileConnecting' in row && row.pendingWhileConnecting ? { ...row, value: 'Loading…' } : row))
    : statsState.rows;
  return { connecting, error: statsState.error, loading: statsState.loading, rows, updatedAt: statsState.updatedAt };
};

export default useP2PStats;
