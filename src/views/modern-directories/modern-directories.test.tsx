// @vitest-environment jsdom

import '../../lib/test-utils/jsdom-storage';
import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useVotedWinnersStore from '../../stores/use-voted-winners-store';
import ModernDirectories from './modern-directories';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  tally: { state: 'unavailable', reason: 'no-voter' } as Record<string, unknown>,
  toggleVote: vi.fn(async () => ({ status: 'voted' })),
  loadedNames: [] as (string | undefined)[],
  cachedNames: new Set<string | undefined>(),
  params: {} as { directoryCode?: string },
  searchParams: new URLSearchParams(),
  setSearchParams: vi.fn(),
  registry: {
    codes: ['memes', 'news'],
    settled: true,
    defaults: {
      directories: {
        memes: { title: 'Memes', description: 'Memes of all kinds', tags: ['humor'] },
        news: { title: 'News', description: 'World news', tags: ['world'] },
      },
    },
  },
  lists: {
    memes: {
      list: {
        revision: 3,
        directoryCode: 'memes',
        communities: [
          { address: 'second.bso', publicKey: '12D3KooWSecond', score: 1, owner: 'bob.bso' },
          { address: 'first.bso', publicKey: '12D3KooWFirst', score: 5, owner: 'alice.bso' },
        ],
      },
    },
    news: { list: { revision: 1, directoryCode: 'news', communities: [{ address: 'world.bso', score: 1 }] } },
  } as Record<string, { list?: Record<string, any>; error?: Error }>,
}));

vi.mock('../../hooks/use-vote-tally', () => ({ useVoteTally: () => testState.tally }));
vi.mock('../../hooks/use-directory-vote', () => ({ useDirectoryVote: () => ({ toggleVote: testState.toggleVote }) }));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({ pkc: {} }),
  useCommunities: ({ communities, onlyIfCached }: { communities: { name?: string }[]; onlyIfCached?: boolean }) => {
    const names = communities.map(({ name }) => name);
    if (!onlyIfCached) {
      testState.loadedNames = names;
      names.forEach((name) => testState.cachedNames.add(name));
    }
    const cached = names.filter((name) => testState.cachedNames.has(name));
    return { communities: cached.map((name) => ({ address: name, createdAt: 1, title: name === 'first.bso' ? 'First' : 'Second' })) };
  },
}));
vi.mock('react-i18next', () => ({
  Trans: ({ i18nKey }: { i18nKey: string }) => i18nKey,
  useTranslation: () => ({ t: (key: string, values?: { address?: string }) => (values?.address ? `${key} ${values.address}` : key) }),
}));
vi.mock('react-router-dom', () => ({
  Link: ({ children, to, className }: { children: React.ReactNode; to: string; className?: string }) => createElement('a', { href: to, className }, children),
  useParams: () => testState.params,
  useSearchParams: () => [testState.searchParams, testState.setSearchParams],
}));
vi.mock('../../hooks/use-directory-registry', () => ({ useDirectoryRegistry: () => testState.registry }));
vi.mock('../../hooks/use-directory-list', () => ({ useDirectoryList: (code: string) => testState.lists[code] ?? {} }));
vi.mock('../../components/modern-community-about', () => ({ ModernJoinButton: ({ address }: { address: string }) => createElement('button', null, `join ${address}`) }));
vi.mock('../../components/modern-community-row', () => ({
  default: ({ address, community, facts, directoryCode }: { address: string; community?: object; facts?: React.ReactNode; directoryCode?: string }) =>
    createElement('article', { 'data-address': address, 'data-loaded': Boolean(community), 'data-directory': directoryCode }, facts),
}));
vi.mock('../../components/modern-layout', () => ({
  ModernColumns: ({ children }: { children: React.ReactNode }) => createElement('div', null, children),
  ModernRailSection: ({ children }: { children: React.ReactNode }) => createElement('aside', null, children),
  modernStyles: {},
}));

let container: HTMLDivElement;
let root: Root;

const render = async () => {
  await act(async () => root.render(createElement(ModernDirectories)));
  // The voting code is downloaded on demand.
  await act(async () => void (await vi.dynamicImportSettled()));
};

describe('ModernDirectories', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('scrollTo', vi.fn());
    testState.params = {};
    testState.cachedNames.clear();
    useVotedWinnersStore.setState({ winners: {} });
    testState.tally = { state: 'unavailable', reason: 'no-voter' };
    testState.searchParams = new URLSearchParams();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it('lists the directories matching the search, with each winner and a tag that searches for itself', async () => {
    testState.searchParams = new URLSearchParams('q=humor');
    await render();

    const cards = Array.from(container.querySelectorAll('ul > li')).filter((item) => item.textContent?.includes('s/'));
    expect(cards.map((card) => card.querySelector('a')?.getAttribute('href'))).toEqual(['/communities/directories/memes']);
    expect(cards[0].textContent).toContain('s/first.bso');
    expect(container.textContent).toContain('join first.bso');

    const tag = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'humor')!;
    await act(async () => tag.click());
    expect(testState.setSearchParams).toHaveBeenCalledWith(new URLSearchParams('q=humor'), { replace: true });
  });

  it('ranks a directory’s candidates by score and marks the winner', async () => {
    testState.params = { directoryCode: 'memes' };
    await render();

    const rows = Array.from(container.querySelectorAll('article'));
    expect(rows.map((row) => row.getAttribute('data-address'))).toEqual(['first.bso', 'second.bso']);
    expect(rows[0].textContent).toContain('winner');
    expect(rows[0].textContent).toContain('u/alice.bso');
    expect(rows[1].textContent).not.toContain('winner');
  });

  const liveTally = (bucketChainId: number) => ({
    state: 'ready',
    criteria: { bucketChainId },
    contest: {},
    tally: {
      contestId: 'seedit-dir-memes-vote-test-1',
      ranking: [
        { community: { name: 'second.bso', publicKey: '12D3KooWSecond' }, weight: BigInt(9), chainVerified: true, nameResolved: true },
        { community: { name: 'nominee.bso', publicKey: '12D3KooWNominee' }, weight: BigInt(3), chainVerified: false, nameResolved: true },
      ],
    },
  });
  const readRows = () =>
    Array.from(container.querySelectorAll('ol > li')).map((item) => [item.querySelector('article')?.getAttribute('data-address'), item.textContent?.includes('winner')]);

  it('shows testnet votes and nominations without changing the listed order or the winner', async () => {
    testState.params = { directoryCode: 'memes' };
    testState.tally = liveTally(84532);
    await render();

    expect(readRows()).toEqual([
      ['first.bso', true],
      ['second.bso', false],
      ['nominee.bso', false],
    ]);
    const [, second, nominee] = Array.from(container.querySelectorAll('ol > li'));
    expect(second.textContent).toContain('9');
    expect(nominee.textContent).toContain('directory_nominated');
    expect(nominee.querySelector('[aria-label="pending"]')).not.toBeNull();
    // Joining a nomination must not be recorded as following the directory's recommendation.
    expect(nominee.querySelector('article')?.hasAttribute('data-directory')).toBe(false);

    await act(async () => second.querySelector<HTMLButtonElement>('button[aria-label="upvote"]')!.click());
    expect(testState.toggleVote).toHaveBeenCalledWith({ name: 'second.bso', publicKey: '12D3KooWSecond' });
  });

  it('orders by mainnet votes and names the community the route opens as the winner', async () => {
    testState.params = { directoryCode: 'memes' };
    testState.tally = liveTally(1);
    useVotedWinnersStore.setState({ winners: { memes: { address: 'second.bso', publicKey: '12D3KooWSecond' } } });
    await render();

    expect(readRows()).toEqual([
      ['second.bso', true],
      ['nominee.bso', false],
      ['first.bso', false],
    ]);
    // Only the published winner is joined as the directory's choice; the voted one is not that list revision's winner.
    expect(Array.from(container.querySelectorAll('article')).map((row) => row.getAttribute('data-directory'))).toEqual([null, null, 'memes']);
  });

  it('loads a submitted community only once its votes are confirmed', async () => {
    testState.params = { directoryCode: 'memes' };
    const live = liveTally(1);
    testState.tally = live;
    const isNomineeLoaded = () => container.querySelector('[data-address="nominee.bso"]')?.getAttribute('data-loaded');
    const renderAgain = async (chainVerified: boolean) => {
      await act(async () => root.render(null));
      live.tally.ranking[1].chainVerified = chainVerified;
      await render();
    };
    await render();
    expect(testState.loadedNames).toEqual(['second.bso', 'first.bso']);
    expect(isNomineeLoaded()).toBe('false');

    await renderAgain(true);
    expect(testState.loadedNames).toEqual(['second.bso', 'nominee.bso', 'first.bso']);
    expect(isNomineeLoaded()).toBe('true');

    // A new vote for it has to be confirmed again, which must not take its details off the page.
    await renderAgain(false);
    expect(isNomineeLoaded()).toBe('true');
  });

  it('keeps a submitted key apart from the published winner with the same name', async () => {
    const consoleError = vi.spyOn(console, 'error');
    testState.params = { directoryCode: 'memes' };
    const live = liveTally(84532);
    live.tally.ranking = [{ community: { name: 'first.bso', publicKey: '12D3KooWNewKey' }, weight: BigInt(4), chainVerified: true, nameResolved: true }];
    testState.tally = live;
    await render();

    expect(readRows()).toEqual([
      ['first.bso', true],
      ['second.bso', false],
      ['first.bso', false],
    ]);
    expect(Array.from(container.querySelectorAll('article')).map((row) => row.getAttribute('data-directory'))).toEqual(['memes', null, null]);
    // React reports two rows with one key.
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('offers to join the saved voted winner when the list failed to load, but not while it loads', async () => {
    useVotedWinnersStore.setState({ winners: { memes: { address: 'voted-memes.bso' }, news: { address: 'voted-news.bso' } } });
    const { lists } = testState;
    testState.lists = { memes: {}, news: { error: new Error('Directory list request failed with 503') } };
    await render();
    testState.lists = lists;

    expect(container.textContent).toContain('join voted-news.bso');
    expect(container.textContent).not.toContain('join voted-memes.bso');
  });

  it('shows not found for a code that names no directory', async () => {
    testState.params = { directoryCode: 'not-a-directory' };
    await render();
    expect(container.textContent).toContain('page_not_found');
    expect(container.querySelector('article')).toBeNull();
  });
});
