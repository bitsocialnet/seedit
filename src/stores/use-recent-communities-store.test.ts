// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from 'vitest';
import useRecentCommunitiesStore, { MAX_RECENT_COMMUNITIES } from './use-recent-communities-store';

describe('useRecentCommunitiesStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useRecentCommunitiesStore.setState({ addresses: [] });
  });

  it('lists the communities visited last first, each once, and remembers them', () => {
    const { visitCommunity } = useRecentCommunitiesStore.getState();
    visitCommunity('a.bso');
    visitCommunity('b.bso');
    visitCommunity('a.bso');

    expect(useRecentCommunitiesStore.getState().addresses).toEqual(['a.bso', 'b.bso']);
    expect(JSON.parse(localStorage.getItem('modernRecentCommunities') ?? '[]')).toEqual(['a.bso', 'b.bso']);
  });

  it(`keeps the last ${MAX_RECENT_COMMUNITIES}`, () => {
    const { visitCommunity } = useRecentCommunitiesStore.getState();
    ['a', 'b', 'c', 'd', 'e', 'f'].forEach((name) => visitCommunity(`${name}.bso`));

    expect(useRecentCommunitiesStore.getState().addresses).toEqual(['f.bso', 'e.bso', 'd.bso', 'c.bso', 'b.bso']);
  });

  it('forgets a community, and remembers that too', () => {
    const { visitCommunity, forgetCommunity } = useRecentCommunitiesStore.getState();
    visitCommunity('a.bso');
    visitCommunity('b.bso');
    forgetCommunity('a.bso');
    forgetCommunity('missing.bso');

    expect(useRecentCommunitiesStore.getState().addresses).toEqual(['b.bso']);
    expect(JSON.parse(localStorage.getItem('modernRecentCommunities') ?? '[]')).toEqual(['b.bso']);
  });
});
