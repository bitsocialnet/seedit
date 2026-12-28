// @vitest-environment jsdom

import '../lib/test-utils/jsdom-storage';
import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// The package's stores import each other in a cycle that only resolves from its entry point, which the app loads first.
import '@bitsocial/bitsocial-react-hooks';
import communitiesStore from '@bitsocial/bitsocial-react-hooks/dist/stores/communities/communities-store.js';
import { __resetDirectoryVoteVisitsForTests, getDirectoryVoteVisits } from '../lib/directory-vote-visits';
import { getVendoredDirectoryList } from '../lib/utils/vendored-directory-lists';
import useDirectoryVotesStore from '../stores/use-directory-votes-store';
import { useDirectoryVoteVisits } from './use-directory-vote-visits';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void) => void }).act as (callback: () => void) => void;

// A candidate of the bundled news directory.
const NEWS_COMMUNITY = getVendoredDirectoryList('news')!.communities[0].address;

const vote = {
  address: '0xabc',
  contestId: 'seedit-dir-memes-vote-test-1',
  topic: 'topic-memes',
  community: { name: 'challenger.bso', publicKey: '12D3KooWChallenger' },
  blockNumber: 1800,
};

describe('useDirectoryVoteVisits', () => {
  let root: Root;
  let now: number;

  beforeEach(() => {
    now = 1_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    useDirectoryVotesStore.setState({ votes: {} });
    communitiesStore.setState({ communities: {} });
    __resetDirectoryVoteVisitsForTests();
    root = createRoot(document.createElement('div'));
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.restoreAllMocks();
  });

  const mount = (routeIdentifier: string) => {
    const Harness = () => {
      useDirectoryVoteVisits(routeIdentifier);
      return null;
    };
    act(() => root.render(createElement(Harness)));
  };

  it("records a visit to the directory's own route, and again when the tab comes back into view", () => {
    useDirectoryVotesStore.getState().setVote(vote);
    mount('memes');
    expect(getDirectoryVoteVisits()).toEqual({ memes: 1_000 });

    now = 2_000;
    act(() => document.dispatchEvent(new Event('visibilitychange')));

    expect(getDirectoryVoteVisits()).toEqual({ memes: 2_000 });
  });

  it('records a visit to the community voted for, outside its directory route', () => {
    useDirectoryVotesStore.getState().setVote(vote);
    mount('challenger.bso');

    expect(getDirectoryVoteVisits()).toEqual({ memes: 1_000 });
  });

  it('matches the short route of a .bso community to its vote', () => {
    useDirectoryVotesStore.getState().setVote(vote);
    mount('challenger');

    expect(getDirectoryVoteVisits()).toEqual({ memes: 1_000 });
  });

  it('records a visit to a community voted for by public key alone, browsed by name, once its record loads', () => {
    useDirectoryVotesStore.getState().setVote({ ...vote, community: { publicKey: '12D3KooWUnlisted' } });
    mount('unlisted.bso');
    expect(getDirectoryVoteVisits()).toEqual({});

    act(() =>
      communitiesStore.setState({
        communities: { 'unlisted.bso': { address: 'unlisted.bso', name: 'unlisted.bso', publicKey: '12D3KooWUnlisted' } },
      }),
    );

    expect(getDirectoryVoteVisits()).toEqual({ memes: 1_000 });
  });

  it("records only the newly matched directory when the community's key loads after a refresh of the route's vote", () => {
    const publicKey = '12D3KooWNews';
    const routeVote = { ...vote, contestId: 'seedit-dir-news-vote-test-1', topic: 'topic-news' };
    useDirectoryVotesStore.getState().setVote(routeVote);
    useDirectoryVotesStore.getState().setVote({ ...vote, community: { publicKey } });
    mount(NEWS_COMMUNITY);
    expect(getDirectoryVoteVisits()).toEqual({ news: 1_000 });

    now = 2_000;
    act(() => useDirectoryVotesStore.getState().setVote({ ...routeVote, blockNumber: 362 * 1800, refreshedAt: 2_000 }));
    now = 3_000;
    act(() => communitiesStore.setState({ communities: { [publicKey]: { address: NEWS_COMMUNITY, publicKey } } }));

    expect(getDirectoryVoteVisits()).toEqual({ news: 1_000, memes: 3_000 });

    now = 4_000;
    act(() => document.dispatchEvent(new Event('visibilitychange')));

    expect(getDirectoryVoteVisits()).toEqual({ news: 4_000, memes: 4_000 });
  });

  it('records nothing in a directory the user does not vote in', () => {
    mount('memes');

    expect(getDirectoryVoteVisits()).toEqual({});
  });

  it('does not count a background refresh of the vote as a visit', () => {
    useDirectoryVotesStore.getState().setVote(vote);
    mount('memes');

    now = 2_000;
    act(() => useDirectoryVotesStore.getState().setVote({ ...vote, blockNumber: 362 * 1800, refreshedAt: 2_000 }));

    expect(getDirectoryVoteVisits()).toEqual({ memes: 1_000 });
  });
});
