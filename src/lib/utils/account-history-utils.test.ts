import { type Comment } from '@bitsocial/bitsocial-react-hooks';
import { describe, expect, it } from 'vitest';
import {
  filterOptimisticLocalPosts,
  getAccountHistoryOrder,
  getAccountHistoryPage,
  getOldestAccountHistoryTimestamp,
  isAccountPost,
  isAccountReply,
  mergeProfilePostsWithAccountComments,
  mergeRepliesWithPendingAccountReplies,
} from './account-history-utils';

describe('account-history-utils', () => {
  it('maps profile sort labels to hook order values', () => {
    expect(getAccountHistoryOrder('new')).toBe('desc');
    expect(getAccountHistoryOrder('old')).toBe('asc');
    expect(getAccountHistoryOrder('anything-else')).toBe('asc');
  });

  it('converts visible profile pages to zero-based hook pages', () => {
    expect(getAccountHistoryPage(1)).toBe(0);
    expect(getAccountHistoryPage(3)).toBe(2);
    expect(getAccountHistoryPage(0)).toBe(0);
  });

  it('reads the oldest account timestamp from the cheapest paged result', () => {
    expect(getOldestAccountHistoryTimestamp([{ timestamp: 123 }])).toBe(123);
    expect(getOldestAccountHistoryTimestamp([], 456)).toBe(456);
  });

  it('keeps unpublished account replies first without duplicating published replies', () => {
    const publishedReplies: Comment[] = [{ cid: 'published-1' }, { cid: 'published-2' }];
    const accountReplies: Comment[] = [{ cid: 'pending-1' }, { cid: 'published-1' }, { cid: 'pending-2' }];

    expect(mergeRepliesWithPendingAccountReplies(publishedReplies, accountReplies)).toEqual([
      { cid: 'pending-2' },
      { cid: 'pending-1' },
      { cid: 'published-1' },
      { cid: 'published-2' },
    ]);
  });

  it('filters optimistic local posts after narrowing account comments by community and recency', () => {
    const nowSeconds = 10_000;
    const accountComments: Comment[] = [
      { cid: 'keep-legacy', postCid: 'keep-legacy', state: 'succeeded', timestamp: 9_500, communityAddress: 'cats' },
      { cid: 'keep-newer', postCid: 'keep-newer', state: 'succeeded', timestamp: 9_700, communityAddress: 'cats' },
      { cid: 'skip-existing', postCid: 'skip-existing', state: 'succeeded', timestamp: 9_800, communityAddress: 'cats' },
      { cid: 'skip-reply', postCid: 'parent', state: 'succeeded', timestamp: 9_900, communityAddress: 'cats' },
      { cid: 'skip-old', postCid: 'skip-old', state: 'succeeded', timestamp: 6_000, communityAddress: 'cats' },
      { cid: 'skip-removed', postCid: 'skip-removed', state: 'succeeded', timestamp: 9_900, communityAddress: 'cats', removed: true },
      { cid: 'skip-pending', postCid: 'skip-pending', state: 'pending', timestamp: 9_900, communityAddress: 'cats' },
      { cid: 'skip-other-community', postCid: 'skip-other-community', state: 'succeeded', timestamp: 9_900, communityAddress: 'dogs' },
    ];

    const feed: Comment[] = [{ cid: 'skip-existing' }];

    expect(filterOptimisticLocalPosts(accountComments, feed, 'cats', nowSeconds)).toEqual([
      { cid: 'keep-legacy', postCid: 'keep-legacy', state: 'succeeded', timestamp: 9_500, communityAddress: 'cats' },
      { cid: 'keep-newer', postCid: 'keep-newer', state: 'succeeded', timestamp: 9_700, communityAddress: 'cats' },
    ]);
  });

  it('tells posts, which have no parentCid key, from replies', () => {
    const post = { cid: 'post', timestamp: 1 } as Comment;
    const reply = { cid: 'reply', parentCid: 'post', timestamp: 2 } as Comment;
    expect(isAccountPost(post)).toBe(true);
    expect(isAccountPost(reply)).toBe(false);
    expect(isAccountReply(post)).toBe(false);
    expect(isAccountReply(reply)).toBe(true);
  });

  it('uses the copy once, sorts by original timestamp, and respects moderation of the copy itself', () => {
    const profileAddress = '12D3KooWCm8hzun1TM8VqVowUqkE8CYsYAE6LzMCoXRsq8ZaYUEu';
    const signature = { type: 'ed25519', publicKey: 'K78ZChw9hQ839Qj5DcmWUP/OSd+oFi/XIQHEjCmv8Zo' };
    const copy = { cid: 'copy', timestamp: 300, communityAddress: profileAddress, crosspost: { cid: 'original', comment: { timestamp: 100, signature } } };
    const options = { order: 'desc' as const, profileHasMore: false, profileAddress };
    const recent = { cid: 'recent', timestamp: 200 };
    expect(mergeProfilePostsWithAccountComments([copy], [recent, copy, { cid: 'original', timestamp: 100 }], options)).toEqual([recent, copy]);
    expect(mergeProfilePostsWithAccountComments([{ ...copy, removed: true }], [recent, copy], options)).toEqual([recent]);
    expect(mergeProfilePostsWithAccountComments([{ ...copy, edit: { deleted: true } }], [], options)).toEqual([]);
  });

  it("merges a profile's posts with this device's history once each, newest first", () => {
    const profilePosts: Comment[] = [
      { cid: 'from-other-device', timestamp: 300 },
      { cid: 'from-this-device', timestamp: 200 },
    ];
    const accountComments: Comment[] = [
      { index: 2, timestamp: 400 },
      { index: 1, cid: 'from-this-device', timestamp: 200 },
      { index: 0, cid: 'elsewhere', timestamp: 100 },
    ];

    expect(mergeProfilePostsWithAccountComments(profilePosts, accountComments, { order: 'desc', profileHasMore: false }).map((c) => c.cid ?? c.index)).toEqual([
      2,
      'from-other-device',
      'from-this-device',
      'elsewhere',
    ]);
    expect(mergeProfilePostsWithAccountComments(profilePosts, accountComments, { order: 'asc', profileHasMore: false }).map((c) => c.cid ?? c.index)).toEqual([
      'elsewhere',
      'from-this-device',
      'from-other-device',
      2,
    ]);
  });

  it("holds back this device's comments past the last loaded profile post until the profile has no more pages", () => {
    const profilePosts: Comment[] = [{ cid: 'loaded', timestamp: 300 }];
    const accountComments: Comment[] = [
      { index: 1, cid: 'newer', timestamp: 400 },
      { index: 0, cid: 'older', timestamp: 100 },
    ];

    expect(mergeProfilePostsWithAccountComments(profilePosts, accountComments, { order: 'desc', profileHasMore: true }).map((c) => c.cid)).toEqual(['newer', 'loaded']);
    expect(mergeProfilePostsWithAccountComments(profilePosts, accountComments, { order: 'asc', profileHasMore: true }).map((c) => c.cid)).toEqual(['older', 'loaded']);
    // Before the profile's first page arrives, this device's history shows on its own.
    expect(mergeProfilePostsWithAccountComments([], accountComments, { order: 'desc', profileHasMore: true }).map((c) => c.cid)).toEqual(['newer', 'older']);
  });
});
