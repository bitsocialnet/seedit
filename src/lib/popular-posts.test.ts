import { describe, expect, it } from 'vitest';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import { getCommunityTopPosts, getPopularPostPool, MAX_POPULAR_POSTS, popularityScore, toPopularPosts } from './popular-posts';

const NOW = 1_800_000_000;
const DAY = 24 * 3600;

const post = (fields: Partial<Comment>): Comment => ({ cid: `cid-${Math.random()}`, title: 'a post', timestamp: NOW - DAY, replyCount: 0, ...fields }) as Comment;

describe('popularityScore', () => {
  it('ranks recent replies above older ones', () => {
    const recent = post({ replyCount: 5, lastReplyTimestamp: NOW - 3600 });
    const stale = post({ replyCount: 20, lastReplyTimestamp: NOW - 30 * DAY });
    expect(popularityScore(recent, NOW)).toBeGreaterThan(popularityScore(stale, NOW));
  });
});

describe('getCommunityTopPosts', () => {
  it("takes each community's most popular post, most popular first", () => {
    const quiet = post({ cid: 'quiet', replyCount: 1 });
    const busy = post({ cid: 'busy', replyCount: 40 });
    const busier = post({ cid: 'busier', replyCount: 60 });
    const top = getCommunityTopPosts(
      [
        { address: 'a.bso', posts: [quiet, busy] },
        { address: 'b.bso', posts: [busier] },
      ],
      NOW,
    );
    expect(top.map(({ post }) => post.cid)).toEqual(['busier', 'busy']);
  });

  it('skips pinned, locked, removed and untitled posts, and communities still loading', () => {
    const top = getCommunityTopPosts(
      [
        { address: 'a.bso', posts: [post({ pinned: true }), post({ locked: true }), post({ removed: true }), post({ title: undefined })] },
        { address: 'b.bso', posts: undefined },
      ],
      NOW,
    );
    expect(top).toEqual([]);
  });

  it("falls back to a community's next post when its best one links what a more popular pick links", () => {
    const top = getCommunityTopPosts(
      [
        { address: 'a.bso', posts: [post({ cid: 'first', replyCount: 50, link: 'https://example.com/cat.png' })] },
        {
          address: 'b.bso',
          posts: [post({ cid: 'repost', replyCount: 30, link: 'https://example.com/cat.png' }), post({ cid: 'own', replyCount: 10 })],
        },
      ],
      NOW,
    );
    expect(top.map(({ post }) => post.cid)).toEqual(['first', 'own']);
  });

  it('counts an address listed twice once', () => {
    const posts = [post({ cid: 'only' })];
    expect(
      getCommunityTopPosts(
        [
          { address: 'a.bso', posts },
          { address: 'a.bso', posts },
        ],
        NOW,
      ),
    ).toHaveLength(1);
  });
});

describe('toPopularPosts', () => {
  it('shows at most the card size, most popular first', () => {
    const candidates = Array.from({ length: 20 }, (_, index) => ({ post: post({ cid: `p${index}` }), score: index }));
    const shown = toPopularPosts(getPopularPostPool([...candidates].sort((a, b) => b.score - a.score)));
    expect(shown).toHaveLength(MAX_POPULAR_POSTS);
    const scores = shown.map(({ cid }) => Number(cid?.slice(1)));
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });
});
