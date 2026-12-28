// @vitest-environment jsdom

import { readdirSync, readFileSync } from 'node:fs';
import '../../lib/test-utils/jsdom-storage';
import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { HashRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useVotedWinnersStore from '../../stores/use-voted-winners-store';
import { DirectoryCandidates, DirectoryIndex, DirectoryVoteNotice } from './directory-vote';

const votingState = vi.hoisted(() => ({
  tally: { state: 'unavailable', reason: 'no-voter' } as Record<string, unknown>,
  toggleVote: vi.fn(async () => ({ status: 'voted' })),
}));

vi.mock('../../hooks/use-vote-tally', () => ({ useVoteTally: () => votingState.tally }));
vi.mock('../../hooks/use-directory-vote', () => ({ useDirectoryVote: () => ({ toggleVote: votingState.toggleVote }) }));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({ pkc: {} }),
  useCommunities: () => ({
    communities: {
      'aww.bso': { address: 'aww.bso', title: 'Aww' },
      'cute-animals.bso': { address: 'cute-animals.bso', description: 'A community for wildlife fans', title: 'Cute Animals' },
    },
  }),
}));

vi.mock('../../components/subscribe-button', async () => {
  const { createElement } = await import('react');

  return {
    default: ({ address, directoryCode, directoryRevision }: { address?: string; directoryCode?: string; directoryRevision?: number }) =>
      createElement(
        'span',
        {
          'data-directory-subscription': directoryCode,
          'data-address': address,
          'data-revision': directoryRevision,
        },
        'join',
      ),
  };
});

vi.mock('react-i18next', () => ({
  Trans: ({ i18nKey }: { i18nKey: string }) => i18nKey,
  useTranslation: () => ({
    t: (key: string, values?: Record<string, string | number>) => {
      const translations: Record<string, string> = {
        directory_route_currently_recommends: `s/${values?.directoryCode} currently recommends`,
        directory_candidates_count: `candidates: ${values?.count}`,
        directory_list_revision: `directory revision ${values?.revision}`,
        directory_vote_explanation: "Seedit's short s/ routes are directories: communities compete for each route, and the highest rated candidate resolves it.",
        directory_winner_explanation: 'Highest rated candidate, so it currently resolves this route.',
        current_winner: 'current winner:',
        search_directories: 'search directories',
        search_communities: 'search communities in this directory',
        no_directories_found: 'no directories found',
        no_matches_found_for: `no matches found for "${values?.query}"`,
        back_to_all_directories: 'back to all directories',
      };
      return translations[key] ?? key;
    },
  }),
}));

const unfetchedLists = vi.hoisted(() => new Map<string, { loading: boolean; error: Error | null }>());

vi.mock('../../hooks/use-directory-list', () => ({
  useDirectoryList: (directoryCode: string) => {
    const unfetched = unfetchedLists.get(directoryCode);
    if (unfetched) return { list: null, ...unfetched };
    return {
      list: {
        schemaVersion: 1,
        revision: 3,
        directoryCode,
        tags: directoryCode === 'aww' ? ['animals', 'cute'] : ['discussion'],
        communities:
          directoryCode === 'aww'
            ? [
                { address: 'aww.bso', publicKey: '12D3KooWAww', owner: 'first-owner.bso', score: 10, tags: ['cute'] },
                { address: 'cute-animals.bso', publicKey: '12D3KooWCute', owner: 'second-owner.bso', score: 5, tags: ['animals'] },
              ]
            : [{ address: `${directoryCode}.bso` }],
      },
      loading: false,
      error: null,
    };
  },
}));

interface MockItemProps {
  community: { address: string; title?: string };
  index: number;
  isWinner: boolean;
  score?: string | number;
  isNominated: boolean;
  vote: { disabled: boolean; onVote: () => void };
}

vi.mock('./community-item', () => ({
  default: ({ community, index, isWinner, score, isNominated, vote }: MockItemProps) =>
    createElement(
      'div',
      {
        'data-community-address': community.address,
        'data-rank': index + 1,
        'data-winner': isWinner,
        'data-score': score,
        'data-nominated': isNominated,
      },
      community.title ?? community.address,
      createElement('button', { type: 'button', disabled: vote.disabled, onClick: vote.onVote }, 'vote'),
    ),
  NoCommunitiesMessage: () => createElement('div', null, 'nothing found'),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

let root: Root;
let container: HTMLDivElement;

const render = async (element: React.ReactNode) => {
  await act(async () => {
    root.render(createElement(HashRouter, null, element));
  });
  // The voting code is downloaded on demand.
  await act(async () => void (await vi.dynamicImportSettled()));
};

// A new key remounts the page, so it reads the mocked vote again.
let visit = 0;
const renderCandidates = (directoryCode: string) => {
  window.location.hash = `#/communities/directories/${directoryCode}`;
  return render(
    createElement(Routes, { key: visit++ }, createElement(Route, { path: '/communities/directories/:directoryCode', element: createElement(DirectoryCandidates) })),
  );
};

const liveTally = (bucketChainId: number, weights: Record<string, number>, state: { chainVerified?: boolean; nameResolved?: boolean } = {}) => ({
  state: 'ready',
  criteria: { bucketChainId },
  contest: {},
  tally: {
    contestId: 'seedit-dir-aww-vote-test-1',
    ranking: Object.entries(weights).map(([publicKey, weight]) => ({ community: { publicKey }, weight: BigInt(weight), chainVerified: true, ...state })),
  },
});

const readRows = () =>
  Array.from(container.querySelectorAll('[data-community-address]')).map((row) =>
    ['address', 'score', 'winner', 'nominated'].map((name) => row.getAttribute(name === 'address' ? 'data-community-address' : `data-${name}`)),
  );

describe('directory vote views', () => {
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.location.hash = '';
    unfetchedLists.clear();
    useVotedWinnersStore.setState({ winners: {} });
    votingState.tally = { state: 'unavailable', reason: 'no-voter' };
    votingState.toggleVote.mockClear();
  });

  it('presents the directory index as a descriptive list with explicit winners', async () => {
    await render(createElement(DirectoryIndex));

    const directoryList = container.querySelector('ul[role="list"]');
    const rows = directoryList?.querySelectorAll('li');

    expect(rows).toHaveLength(11);
    expect(rows?.[0].textContent).toContain('s/askseedit: AskSeedit');
    expect(rows?.[0].textContent).toContain('Ask the Seedit community anything');
    expect(rows?.[0].textContent).toContain('current winner:');
    expect(rows?.[0].textContent).toContain('askseedit.bso');
    expect(rows?.[0].textContent).toContain('directory revision 3');
    expect(rows?.[0].textContent).toContain('discussion');
    expect(rows?.[0].textContent).toContain('join');
    expect(rows?.[0].querySelector('[data-directory-subscription="askseedit"]')?.getAttribute('data-address')).toBe('askseedit.bso');
    expect(rows?.[0].querySelector('[data-directory-subscription="askseedit"]')?.getAttribute('data-revision')).toBe('3');
    expect(rows?.[0].querySelector('[title="Highest rated candidate, so it currently resolves this route."]')).toBeNull();
    expect(container.querySelector('input[type="search"]')?.getAttribute('placeholder')).toBe('search directories');
    expect(container.querySelector('form[role="search"] h4')?.textContent).toBe('search directories');
    expect(container.querySelector('form[role="search"] button[type="submit"]')?.getAttribute('aria-label')).toBe('search directories');
  });

  it('filters directories when a tag is selected', async () => {
    await render(createElement(DirectoryIndex));

    const animalsTag = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'animals');
    await act(async () => animalsTag?.click());

    const rows = container.querySelectorAll('ul[role="list"] > li');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('s/aww: Aww');
    expect(rows[1].textContent).toContain('s/cats: Cats');
    expect(container.querySelector<HTMLInputElement>('input[type="search"]')?.value).toBe('animals');
  });

  it('explains the directories', async () => {
    await render(createElement(DirectoryVoteNotice));
    expect(container.textContent).toContain('communities compete for each route');
  });

  it('links an individual directory back to the directory index', async () => {
    await renderCandidates('aww');

    const backLink = container.querySelector<HTMLAnchorElement>('a[href="#/communities/directories"]');

    expect(backLink?.textContent).toContain('back to all directories');
  });

  it('shows a directory list that has not been fetched yet as loading or failed, not as empty', async () => {
    unfetchedLists.set('aww', { loading: true, error: null });
    unfetchedLists.set('cats', { loading: false, error: new Error('Directory list request failed with 503') });
    await render(createElement(DirectoryIndex));

    const rows = Array.from(container.querySelectorAll('ul[role="list"] > li'));
    const awwRow = rows.find((row) => row.textContent?.includes('s/aww'));
    const catsRow = rows.find((row) => row.textContent?.includes('s/cats'));
    expect(awwRow?.textContent).toContain('loading');
    expect(awwRow?.textContent).not.toContain('candidates:');
    expect(catsRow?.textContent).toContain('failed');
    expect(catsRow?.textContent).not.toContain('candidates:');

    act(() => root.unmount());
    root = createRoot(container);
    await renderCandidates('aww');
    expect(container.textContent).toContain('loading');
    expect(container.textContent).not.toContain('nothing found');

    act(() => root.unmount());
    root = createRoot(container);
    await renderCandidates('cats');
    expect(container.textContent).toContain('Directory list request failed with 503');
    expect(container.textContent).not.toContain('nothing found');
  });

  it('offers to join the saved voted winner by its address when the list failed to load, but not while it loads', async () => {
    useVotedWinnersStore.setState({ winners: { aww: { address: 'voted-aww.bso' }, cats: { address: 'voted-cats.bso' } } });
    unfetchedLists.set('aww', { loading: true, error: null });
    unfetchedLists.set('cats', { loading: false, error: new Error('Directory list request failed with 503') });
    await render(createElement(DirectoryIndex));
    useVotedWinnersStore.setState({ winners: {} });

    // While the list loads, the winner may turn out to be the published one, which is joined with its revision.
    expect(container.querySelector('[data-directory-subscription="aww"]')).toBeNull();
    const join = container.querySelector('[data-directory-subscription="cats"]');
    expect(join?.getAttribute('data-address')).toBe('voted-cats.bso');
    expect(join?.getAttribute('data-revision')).toBeNull();
  });

  it('searches a directory without changing candidate ranks or winner state', async () => {
    await renderCandidates('aww');

    const searchInput = container.querySelector<HTMLInputElement>('input[type="search"]');
    expect(searchInput?.getAttribute('placeholder')).toBe('search communities in this directory');
    expect(container.querySelectorAll('[data-community-address]')).toHaveLength(2);

    await act(async () => {
      const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      valueSetter?.call(searchInput, 'wildlife');
      searchInput?.dispatchEvent(new Event('input', { bubbles: true }));
      searchInput?.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const visibleCandidate = container.querySelector('[data-community-address]');
    expect(container.querySelectorAll('[data-community-address]')).toHaveLength(1);
    expect(visibleCandidate?.getAttribute('data-community-address')).toBe('cute-animals.bso');
    expect(visibleCandidate?.getAttribute('data-rank')).toBe('2');
    expect(visibleCandidate?.getAttribute('data-winner')).toBe('false');
  });

  it('shows testnet votes without changing the listed order or the winner', async () => {
    votingState.tally = liveTally(84532, { '12D3KooWCute': 9, '12D3KooWNominee': 20 });
    await renderCandidates('aww');

    expect(readRows()).toEqual([
      ['aww.bso', '0', 'true', 'false'],
      ['cute-animals.bso', '9', 'false', 'false'],
      ['12D3KooWNominee', '20', 'false', 'true'],
    ]);
  });

  it('orders by mainnet votes and names the community the route opens as the winner', async () => {
    votingState.tally = liveTally(1, { '12D3KooWCute': 9, '12D3KooWAww': 2 });
    await renderCandidates('aww');
    expect(readRows()).toEqual([
      ['cute-animals.bso', '9', 'false', 'false'],
      ['aww.bso', '2', 'true', 'false'],
    ]);

    await act(async () => useVotedWinnersStore.setState({ winners: { aww: { address: 'cute-animals.bso', publicKey: '12D3KooWCute' } } }));
    expect(readRows()).toEqual([
      ['cute-animals.bso', '9', 'true', 'false'],
      ['aww.bso', '2', 'false', 'false'],
    ]);
  });

  it('names a submitted community as the winner, and joins it from the index without recording a directory choice', async () => {
    useVotedWinnersStore.setState({ winners: { aww: { address: '12D3KooWNominee', publicKey: '12D3KooWNominee' } } });
    votingState.tally = liveTally(1, { '12D3KooWNominee': 5 });
    await renderCandidates('aww');
    expect(readRows()[0]).toEqual(['12D3KooWNominee', '5', 'true', 'true']);

    await render(createElement(DirectoryIndex));
    const joinButton = container.querySelector('[data-directory-subscription="aww"]');
    expect(joinButton?.getAttribute('data-address')).toBe('12D3KooWNominee');
    expect(joinButton?.hasAttribute('data-revision')).toBe(false);
  });

  it('keeps the listed winner of a mainnet directory nobody has voted in', async () => {
    votingState.tally = liveTally(1, {});
    await renderCandidates('aww');

    expect(readRows().filter(([, , isWinner]) => isWinner === 'true')).toEqual([['aww.bso', '0', 'true', 'false']]);
  });

  it('votes from a row, and keeps the rows inert without a peer-to-peer node', async () => {
    await renderCandidates('aww');
    const voteButtons = () => container.querySelectorAll<HTMLButtonElement>('[data-community-address] button');
    expect(voteButtons()[1].disabled).toBe(true);
    expect(container.textContent).toContain('directory_voting_unavailable');

    votingState.tally = liveTally(84532, {});
    await renderCandidates('aww');
    await act(async () => voteButtons()[1].click());
    expect(votingState.toggleVote).toHaveBeenCalledWith({ name: 'cute-animals.bso', publicKey: '12D3KooWCute' });
  });
});

describe('directory_vote_explanation', () => {
  it.each(readdirSync('public/translations'))('is translated in %s', (language) => {
    const { directory_vote_explanation: text } = JSON.parse(readFileSync(`public/translations/${language}/default.json`, 'utf8'));
    expect(text).toContain('s/');
  });

  it('says that votes decide what the route opens', () => {
    const { directory_vote_explanation: text } = JSON.parse(readFileSync('public/translations/en/default.json', 'utf8'));
    expect(text).toContain('The route opens the community with the most votes or, without votes, the winner of the published directory list.');
  });
});
