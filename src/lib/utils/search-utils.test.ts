import { describe, expect, it } from 'vitest';
import { getSearchKey, getSearchOptions, getSearchPath, getSearchShortcutPath, getTypedCommentCid, getTypedCommunityAddress } from './search-utils';

describe('search sort and time options', () => {
  it('round-trips old.reddit sort and t params through the results path', () => {
    const path = getSearchPath('test', { nsfw: true, sort: 'top', time: 'week' });

    expect(path).toBe('/search?q=test&nsfw=1&sort=top&t=week');
    expect(getSearchOptions(new URLSearchParams(path.split('?')[1]))).toEqual({ community: undefined, nsfw: true, sort: 'top', time: 'week' });
  });

  it('never writes the defaults and ignores unknown values', () => {
    expect(getSearchPath('test', { sort: 'relevance', time: 'all' })).toBe('/search?q=test');
    expect(getSearchOptions(new URLSearchParams('q=test&sort=hot&t=forever'))).toMatchObject({ sort: undefined, time: undefined });
  });

  it('caches a reordered search separately, and a default choice with the plain search', () => {
    expect(getSearchKey('test', { sort: 'new' })).not.toBe(getSearchKey('test'));
    expect(getSearchKey('test', { time: 'year' })).not.toBe(getSearchKey('test'));
    expect(getSearchKey('test', { sort: 'relevance', time: 'all' })).toBe(getSearchKey('test'));
  });
});

describe('typed addresses and CIDs', () => {
  const peerId = '12D3KooWNMYPSuNadceoKsJ6oUQcxGcfiAsHNpVTt1RQ1zSrKKpo';
  const cidV0 = 'QmUFu8fzuT1th3jJYgR4oRgGpw3sgRALr4nbenA4pyoCav';
  const cidV1 = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi';

  it('reads a .bso name or a peer ID as a community address, as typed and without its s/', () => {
    expect(getTypedCommunityAddress(' business-and-finance.bso ')).toBe('business-and-finance.bso');
    expect(getTypedCommunityAddress('s/Music.bso')).toBe('Music.bso');
    expect(getTypedCommunityAddress(peerId)).toBe(peerId);
  });

  it('reads no address from words, other domains or anything that could leave the route', () => {
    for (const query of ['business', 'hello world.bso', 'example.com', 'music.bso/comments', 'https://x.bso', '.bso', cidV0]) {
      expect(getTypedCommunityAddress(query)).toBeUndefined();
    }
  });

  it('sends an address to its community, a CID to its post and anything else to the search', () => {
    expect(getSearchShortcutPath('s/business-and-finance.bso')).toBe('/s/business-and-finance.bso');
    expect(getSearchShortcutPath(cidV0)).toBe(`/comments/${cidV0}`);
    expect(getSearchShortcutPath('business and finance')).toBeUndefined();
  });

  it('reads a CIDv0 or CIDv1 as a comment CID, and not a peer ID or words', () => {
    expect(getTypedCommentCid(` ${cidV0} `)).toBe(cidV0);
    expect(getTypedCommentCid(cidV1)).toBe(cidV1);
    for (const query of [peerId, 'QmShort', 'business-and-finance.bso', `${cidV0}x`]) {
      expect(getTypedCommentCid(query)).toBeUndefined();
    }
  });
});
