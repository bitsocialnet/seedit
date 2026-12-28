// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import DirectoryVoteKeeper from '.';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void) => void }).act as (cb: () => void) => void;

const hooks = vi.hoisted(() => ({ refresh: vi.fn(), visit: vi.fn(), account: undefined as unknown, watch: vi.fn(), stop: vi.fn() }));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useAccount: () => hooks.account }));
vi.mock('../../hooks/use-vote-tally', () => ({ watchVotedWinners: hooks.watch }));
vi.mock('../../hooks/use-directory-vote-refresh', () => ({ default: hooks.refresh, useDirectoryVoteRefresh: hooks.refresh }));
vi.mock('../../hooks/use-directory-vote-visits', () => ({ default: hooks.visit, useDirectoryVoteVisits: hooks.visit }));

it.each([
  ['/s/memes', 'memes'],
  ['/s/memes-posting.bso/comments/Qm123', 'memes-posting.bso'],
  ['/s/memes-posting%2Ebso', 'memes-posting.bso'],
  ['/communities/directories/memes', 'memes'],
  ['/all', undefined],
])('refreshes votes and counts a visit to %s for %s', (path, visited) => {
  const root = createRoot(document.createElement('div'));
  act(() => root.render(createElement(MemoryRouter, { initialEntries: [path] }, createElement(DirectoryVoteKeeper))));

  expect(hooks.refresh).toHaveBeenCalled();
  expect(hooks.visit.mock.lastCall?.[0]).toBe(visited);
  act(() => root.unmount());
});

it('follows the votes that choose what each directory opens, only with a peer-to-peer node, until the app closes', async () => {
  const actAsync = act as unknown as (cb: () => Promise<void>) => Promise<void>;
  const helia = {};
  hooks.watch.mockReturnValue(hooks.stop);
  vi.stubGlobal('requestIdleCallback', (callback: () => void) => callback());
  const root = createRoot(document.createElement('div'));
  const render = () =>
    actAsync(async () => {
      root.render(createElement(MemoryRouter, null, createElement(DirectoryVoteKeeper)));
      await vi.dynamicImportSettled();
    });

  hooks.account = {};
  await render();
  expect(hooks.watch).not.toHaveBeenCalled();

  hooks.account = { pkc: { clients: { libp2pJsClients: { libp2pjs: { heliaNode: helia } } } } };
  await render();
  expect(hooks.watch).toHaveBeenCalledExactlyOnceWith({ helia, nameResolvers: undefined });

  act(() => root.unmount());
  expect(hooks.stop).toHaveBeenCalledOnce();
  vi.unstubAllGlobals();
});
