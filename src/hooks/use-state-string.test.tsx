// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useStateString, { useFeedStateString } from './use-state-string';

const testState = vi.hoisted(() => ({
  clientsStates: {} as Record<string, string[]>,
  communityStates: vi.fn(() => ({ states: {} })),
  community: { address: 'news.bso', state: 'succeeded' } as Record<string, unknown>,
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useClientsStates: () => ({ states: testState.clientsStates }),
  useCommunity: () => testState.community,
  useCommunitiesStates: testState.communityStates,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let result: string | undefined;

const StateStringHarness = ({ comment }: { comment: Record<string, unknown> }) => {
  result = useStateString(comment);
  return null;
};

const FeedStateStringHarness = ({ communityAddresses }: { communityAddresses: string[] }) => {
  result = useFeedStateString(communityAddresses);
  return null;
};

describe('useStateString', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    result = undefined;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
    testState.clientsStates = {};
    testState.community = { address: 'news.bso', state: 'succeeded' };
  });

  it('describes what each client is fetching', async () => {
    testState.clientsStates = { 'fetching-ipfs': ['https://gateway.example/'] };
    await act(async () => root.render(createElement(StateStringHarness, { comment: { state: 'fetching-ipfs' } })));
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(result).toBe('Fetching IPFS from gateway.example');
  });

  it('gives no loading text to a failed load, even while a client still fetches it', async () => {
    testState.clientsStates = { 'fetching-update-ipns': ['https://gateway.example/'] };
    await act(async () => root.render(createElement(StateStringHarness, { comment: { state: 'failed', updatingState: 'fetching-update-ipns' } })));
    expect(result).toBeUndefined();
  });

  it('gives no loading text to a publication pkc-js reported failed before the hooks did', async () => {
    await act(async () => root.render(createElement(StateStringHarness, { comment: { state: 'pending', publishingState: 'failed', updatingState: 'stopped' } })));
    expect(result).toBeUndefined();
  });

  it('gives no loading text to a draft left unconfirmed after the exchange', async () => {
    await act(async () => root.render(createElement(StateStringHarness, { comment: { state: 'unconfirmed', publishingState: 'unconfirmed' } })));
    expect(result).toBeUndefined();
  });

  it('keeps the local cancellation status out of the network progress text', async () => {
    await act(() => root.render(createElement(StateStringHarness, { comment: { state: 'pending', publishingState: 'cancellation-pending' } })));
    expect(result).toBeUndefined();
  });

  it('describes a loading publication or update', async () => {
    await act(async () => root.render(createElement(StateStringHarness, { comment: { state: 'pending', publishingState: 'publishing-challenge-request' } })));
    expect(result).toBe('Publishing challenge request');
    await act(async () => root.render(createElement(StateStringHarness, { comment: { state: 'fetching-ipns', updatingState: 'waiting-retry' } })));
    expect(result).toBe('Waiting retry');
  });

  it('gives no loading text to a single community feed whose community failed to load', async () => {
    testState.community = { address: 'missing.bso', state: 'failed', updatingState: 'failed' };
    await act(async () => root.render(createElement(FeedStateStringHarness, { communityAddresses: ['missing.bso'] })));
    expect(result).toBeUndefined();
  });

  it('shows the pages a loaded community feed is still fetching', async () => {
    testState.clientsStates = { 'fetching-ipns': ['https://gateway.example/'], 'fetching-page-hot': ['https://rpc.example/'] };
    await act(async () => root.render(createElement(FeedStateStringHarness, { communityAddresses: ['news.bso'] })));
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(result).toBe('Fetching community from gateway.example, fetching page hot from rpc.example');
    expect(testState.communityStates).toHaveBeenLastCalledWith({ communities: [] });
  });
});
