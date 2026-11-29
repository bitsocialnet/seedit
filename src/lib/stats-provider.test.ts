import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearStatsProviderRequestsForTest,
  getProviderPopularPosts,
  parseStatsProviderSnapshot,
  selectProviderPopularPosts,
  type ProviderPostPayload,
} from './stats-provider';

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ validateComment: vi.fn() }));

const NOW = Math.floor(Date.now() / 1000);

const payload = (cid: string, fields: Record<string, unknown> = {}): ProviderPostPayload => ({
  cid,
  raw: {
    comment: { title: `post ${cid}`, depth: 0, timestamp: NOW - 3600, communityPublicKey: 'key-a', ...fields },
    commentUpdate: { cid, replyCount: 3, updatedAt: NOW },
  },
});

describe('parseStatsProviderSnapshot', () => {
  it('reads each community and drops malformed posts', () => {
    const snapshot = parseStatsProviderSnapshot({
      version: 1,
      generatedAt: NOW,
      communities: [
        { address: 'a.bso', publicKey: 'key-a', updatedAt: NOW, posts: [payload('one'), { cid: 'broken' }] },
        { address: 'b.bso', publicKey: null, updatedAt: null, posts: [] },
        { posts: [] },
      ],
    });
    expect(snapshot?.communities.get('a.bso')?.map(({ cid }) => cid)).toEqual(['one']);
    expect(snapshot?.communities.get('b.bso')).toEqual([]);
    expect(snapshot?.communities.size).toBe(2);
  });

  it('rejects anything that is not a version 1 snapshot', () => {
    expect(parseStatsProviderSnapshot({ version: 2, generatedAt: NOW, communities: [] })).toBeNull();
    expect(parseStatsProviderSnapshot({ version: 1, communities: [] })).toBeNull();
    expect(parseStatsProviderSnapshot('nope')).toBeNull();
  });
});

describe('selectProviderPopularPosts', () => {
  it('keeps only the posts that pass verification, as the community they were listed under', async () => {
    const snapshot = parseStatsProviderSnapshot({
      version: 1,
      generatedAt: NOW,
      communities: [
        { address: 'a.bso', posts: [payload('genuine')] },
        { address: 'b.bso', posts: [payload('forged', { communityPublicKey: 'key-a' })] },
      ],
    })!;
    const verify = vi.fn(async (post: ProviderPostPayload, community: { publicKey?: string }) => post.raw.comment.communityPublicKey === community.publicKey);

    const posts = await selectProviderPopularPosts(
      snapshot,
      [
        { address: 'a.bso', publicKey: 'key-a' },
        { address: 'b.bso', publicKey: 'key-b' },
      ],
      verify,
    );

    expect(posts.map(({ cid }) => cid)).toEqual(['genuine']);
    expect(posts[0]).toMatchObject({ communityAddress: 'a.bso', postCid: 'genuine', state: 'succeeded' });
  });
});

describe('getProviderPopularPosts', () => {
  afterEach(() => {
    clearStatsProviderRequestsForTest();
    vi.unstubAllGlobals();
  });

  it('gives nothing when the provider does not answer, so the card loads over P2P', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"error":"Not found"}', { status: 404 })),
    );
    await expect(getProviderPopularPosts([{ address: 'a.bso', publicKey: 'key-a' }])).resolves.toEqual([]);
  });

  it('asks the provider once per page load', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ version: 1, generatedAt: NOW, communities: [] })));
    vi.stubGlobal('fetch', fetchMock);
    await getProviderPopularPosts([{ address: 'a.bso', publicKey: 'key-a' }]);
    await getProviderPopularPosts([{ address: 'b.bso', publicKey: 'key-b' }]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
