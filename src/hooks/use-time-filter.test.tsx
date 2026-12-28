// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useTimeFilter from './use-time-filter';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

type TimeFilterResult = ReturnType<typeof useTimeFilter>;

let container: HTMLDivElement;
let root: Root;
let result: TimeFilterResult | undefined;

const Probe = () => {
  result = useTimeFilter();
  return null;
};

const renderRoute = async (routePath: string, initialEntry: string) => {
  await act(() =>
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: [initialEntry], key: initialEntry },
        createElement(Routes, null, createElement(Route, { path: routePath, element: createElement(Probe) })),
      ),
    ),
  );
};

describe('useTimeFilter', () => {
  beforeEach(() => {
    sessionStorage.clear();
    result = undefined;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it.each([
    ['home', 'sessionTimeFilter-home', '/:sortType/:timeFilterName?', '/top', '/top?t=1w'],
    ['all', 'sessionTimeFilter-all', '/s/all/:sortType/:timeFilterName?', '/s/all/top', '/s/all/top?t=1w'],
    ['moderated', 'sessionTimeFilter-mod', '/s/mod/:sortType/:timeFilterName?', '/s/mod/top', '/s/mod/top?t=1w'],
    ['community', 'sessionTimeFilter-community-example.bso', '/s/:communityAddress/:sortType/:timeFilterName?', '/s/example.bso/top', '/s/example.bso/top?t=1w'],
    ['domain', 'sessionTimeFilter-domain-example.com', '/domain/:domain/:sortType/:timeFilterName?', '/domain/example.com/top', '/domain/example.com/top?t=1w'],
  ])('returns an explicit remembered top route for the %s feed', async (_view, sessionKey, routePath, initialEntry, expectedPath) => {
    sessionStorage.setItem(sessionKey, '1w');

    await renderRoute(routePath, initialEntry);

    expect(result?.preferredTopTimeFilterPath).toBe(expectedPath);
    expect(result?.timeFilterName).toBe('1w');
  });

  it.each([
    ['24h', '24h', 86400],
    ['7d', '1w', 604800],
    ['all', 'all', undefined],
  ])('honors an explicit ?t=%s instead of the saved preference', async (input, name, seconds) => {
    sessionStorage.setItem('sessionTimeFilter-home', '1m');
    await renderRoute('/:sortType/:timeFilterName?', '/top?t=' + input);
    expect(result?.preferredTopTimeFilterPath).toBeNull();
    expect(result?.timeFilterName).toBe(name);
    expect(result?.timeFilterSeconds).toBe(seconds);
  });

  it('moves a legacy top time segment into the query without losing other parameters', async () => {
    sessionStorage.setItem('sessionTimeFilter-home', '1w');

    await renderRoute('/:sortType/:timeFilterName?', '/top/24h/?other=here&t=1m');
    expect(result?.preferredTopTimeFilterPath).toBe('/top?other=here&t=24h');
    expect(result?.timeFilterName).toBe('24h');
  });

  it('replaces an encoded legacy sort and time segment together, preserving the community name', async () => {
    await renderRoute('/s/:communityAddress/:sortType/:timeFilterName?', '/s/topAll/%74opAll/%31w/?from=old');
    expect(result?.preferredTopTimeFilterPath).toBe('/s/topAll/top?from=old&t=1w');
    expect(result?.timeFilterSeconds).toBe(604800);
  });

  it('keeps an explicit query while migrating the old sort name', async () => {
    await renderRoute('/:sortType/:timeFilterName?', '/topAll?t=1m');
    expect(result?.preferredTopTimeFilterPath).toBe('/top?t=1m');
  });

  it('falls back to all time when session storage cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage denied');
    });

    await renderRoute('/:sortType/:timeFilterName?', '/top');

    expect(result?.preferredTopTimeFilterPath).toBeNull();
    expect(result?.timeFilterName).toBe('all');
  });
});
