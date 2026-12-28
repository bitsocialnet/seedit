// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import DirectoryVoteKeeper from '.';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void) => void }).act as (cb: () => void) => void;

const hooks = vi.hoisted(() => ({ refresh: vi.fn(), visit: vi.fn() }));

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
