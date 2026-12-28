// @vitest-environment jsdom

import '../lib/test-utils/jsdom-storage';
import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useVotedWinnersStore from '../stores/use-voted-winners-store';
import { useCommunityDisplayName, useCommunityLink, useCommunityName, useCurrentCommunityName } from './use-community-display-name';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  route: {} as { communityAddress?: string; directoryCode?: string },
  // the current list a directory code reads, standing in for the published list; undefined keeps the bundled one
  liveWinners: {} as Record<string, string | undefined>,
  codes: ['funny'],
}));
vi.mock('./use-directory-registry', () => ({ useDirectoryRegistry: () => ({ codes: testState.codes, settled: true }) }));
vi.mock('./use-resolved-community-route', () => ({ default: () => testState.route }));
vi.mock('./use-directory-list', async () => {
  const { getVendoredDirectoryList } = await import('../lib/utils/vendored-directory-lists');
  const getSnapshot = (directoryCode: string | undefined) => {
    if (!directoryCode) return { list: null, loading: false, error: null };
    const liveWinner = testState.liveWinners[directoryCode];
    const list = liveWinner ? { code: directoryCode, communities: [{ address: liveWinner, score: 1, addedAt: 0 }] } : getVendoredDirectoryList(directoryCode);
    return { list, loading: false, error: null };
  };
  return { useDirectoryList: getSnapshot, getDirectoryListSnapshot: getSnapshot };
});

let names: { name: (address: string | undefined) => string; displayName: (address: string | undefined) => string };
const Harness = () => {
  names = { name: useCommunityName(), displayName: useCommunityDisplayName() };
  return null;
};

let root: Root;

describe('useCommunityName', () => {
  beforeEach(async () => {
    testState.route = {};
    root = createRoot(document.createElement('div'));
    await act(async () => root.render(createElement(Harness)));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it("names a directory's winner by its directory, and any other community by its address", () => {
    expect(names.name('funny-posting.bso')).toBe('funny');
    expect(names.name('Funny-Posting.bso')).toBe('funny');
    expect(names.name('someone-else.bso')).toBe('someone-else.bso');
    expect(names.name(undefined)).toBe('');
    expect(names.displayName('funny-posting.bso')).toBe('s/funny');
    expect(names.displayName(undefined)).toBe('');
  });

  it('names the community the current directory route resolves to by that directory, as the live list picked it', async () => {
    testState.route = { communityAddress: 'new-funny.bso', directoryCode: 'funny' };
    await act(async () => root.render(createElement(Harness)));
    expect(names.name('new-funny.bso')).toBe('funny');
  });
});

describe('a directory whose votes chose another community', () => {
  let current: (address: string | undefined) => string;
  const VotedHarness = () => {
    names = { name: useCommunityName(), displayName: useCommunityDisplayName() };
    current = useCurrentCommunityName();
    return createElement(LinkHarness, { addresses: ['Submitted.bso', 'funny-posting.bso'] });
  };

  beforeEach(() => {
    testState.route = {};
    testState.liveWinners = {};
    testState.codes = ['funny'];
    root = createRoot(document.createElement('div'));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    useVotedWinnersStore.setState({ winners: {} });
  });

  it('names and links that community by the directory, and the published winner by its address, until the votes are gone', async () => {
    await act(async () => root.render(createElement(VotedHarness)));
    await act(async () => useVotedWinnersStore.setState({ winners: { funny: { address: 'submitted.bso' } } }));

    for (const getName of [names.name, current]) {
      expect(getName('Submitted.bso')).toBe('funny');
      expect(getName('funny-posting.bso')).toBe('funny-posting.bso');
    }
    expect(links['Submitted.bso']).toEqual({ name: 'funny', path: '/s/funny' });
    expect(links['funny-posting.bso']).toEqual({ name: 'funny-posting.bso', path: '/s/funny-posting.bso' });

    await act(async () => useVotedWinnersStore.setState({ winners: {} }));
    expect(names.name('funny-posting.bso')).toBe('funny');
    expect(links['funny-posting.bso']).toEqual({ name: 'funny', path: '/s/funny' });
  });

  it('stops naming that community by the directory once the published index drops the directory', async () => {
    useVotedWinnersStore.setState({ winners: { funny: { address: 'submitted.bso' } } });
    await act(async () => root.render(createElement(VotedHarness)));
    expect(names.name('Submitted.bso')).toBe('funny');

    testState.codes = [];
    await act(async () => root.render(createElement(VotedHarness)));
    for (const getName of [names.name, current]) expect(getName('Submitted.bso')).toBe('Submitted.bso');
    expect(links['Submitted.bso']).toEqual({ name: 'Submitted.bso', path: '/s/Submitted.bso' });
  });
});

let links: Record<string, { name: string; path: string }>;
const LinkProbe = ({ address }: { address: string }) => {
  links[address] = useCommunityLink(address);
  return null;
};
const LinkHarness = ({ addresses }: { addresses: string[] }) => {
  links = {};
  return addresses.map((address) => createElement(LinkProbe, { key: address, address }));
};

describe('useCommunityLink', () => {
  beforeEach(() => {
    testState.route = {};
    testState.liveWinners = {};
    root = createRoot(document.createElement('div'));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it("links a directory's current winner by its directory, and any other community by its address", async () => {
    await act(async () => root.render(createElement(LinkHarness, { addresses: ['funny-posting.bso', 'someone-else.bso'] })));
    expect(links['funny-posting.bso']).toEqual({ name: 'funny', path: '/s/funny' });
    expect(links['someone-else.bso']).toEqual({ name: 'someone-else.bso', path: '/s/someone-else.bso' });
  });

  it('links a former winner by its own address once another community holds the directory', async () => {
    testState.liveWinners = { funny: 'new-funny.bso' };
    await act(async () => root.render(createElement(LinkHarness, { addresses: ['funny-posting.bso'] })));
    expect(links['funny-posting.bso']).toEqual({ name: 'funny-posting.bso', path: '/s/funny-posting.bso' });
  });

  it('links the community the current directory route resolves to by that directory', async () => {
    testState.route = { communityAddress: 'new-funny.bso', directoryCode: 'funny' };
    await act(async () => root.render(createElement(LinkHarness, { addresses: ['new-funny.bso'] })));
    expect(links['new-funny.bso']).toEqual({ name: 'funny', path: '/s/funny' });
  });
});

describe('useCurrentCommunityName', () => {
  let currentName: (address: string | undefined) => string;
  const CurrentHarness = () => {
    currentName = useCurrentCommunityName();
    return null;
  };

  beforeEach(async () => {
    testState.route = {};
    testState.liveWinners = {};
    root = createRoot(document.createElement('div'));
    await act(async () => root.render(createElement(CurrentHarness)));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it("names a directory's winner by its directory only while the directory's current list picks it", () => {
    expect(currentName('funny-posting.bso')).toBe('funny');
    testState.liveWinners = { funny: 'new-funny.bso' };
    expect(currentName('funny-posting.bso')).toBe('funny-posting.bso');
  });

  it('names the community the current directory route resolves to by that directory', async () => {
    testState.route = { communityAddress: 'new-funny.bso', directoryCode: 'funny' };
    await act(async () => root.render(createElement(CurrentHarness)));
    expect(currentName('new-funny.bso')).toBe('funny');
  });
});
