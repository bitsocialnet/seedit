import { describe, expect, it } from 'vitest';
import { getReplyContext, includeContextChild } from './cid-utils';
import { getPostContextDepth } from './view-utils';

describe('reply permalink depth', () => {
  const params = { communityAddress: 'example.bso', commentCid: 'target' };
  const pathname = '/s/example.bso/comments/target';
  const target = { cid: 'target' };
  it('accepts a positive decimal integer in a comment permalink', () => {
    expect(getPostContextDepth(pathname, params, '?other=2&context=15')).toBe(15);
    expect(getPostContextDepth('/inbox', params, '?context=2')).toBe(0);
    for (const context of ['', '-2', '0', '1.5', 'Infinity', '0xff', '2e3', '9007199254740992']) {
      expect(getPostContextDepth(pathname, params, '?context=' + context)).toBe(0);
    }
  });

  it('stops at a top-level reply, missing page, or incomplete sort', () => {
    const root = { cid: 'root', parentCid: 'op', replies: { pages: { best: { comments: [target] } } } };
    const post = { cid: 'op', replies: { pages: { topAll: {}, best: { comments: [root] } } } };
    expect(getReplyContext(target, post, Number.MAX_SAFE_INTEGER).root).toBe(root);
    expect(getReplyContext(target, post, 0).root).toBe(target);
    expect(getReplyContext(root, post, 3).root).toBe(root);
    expect(getReplyContext({ cid: 'missing' }, post, 1).root.cid).toBe('missing');
    expect(getReplyContext(target, undefined, 1).root).toBe(target);
  });

  it('adds only the missing branch from another sort, preserving a newer rendered copy', () => {
    const sibling = { cid: 'other' };
    const parent = { cid: 'parent', parentCid: 'op', replies: { pages: { topAll: { comments: [sibling] }, best: { comments: [target] } } } };
    const post = { cid: 'op', replies: { pages: { best: { comments: [parent] } } } };
    const { root, path } = getReplyContext(target, post, 1);
    expect(root).toBe(parent);
    const child = path.get(parent.cid);
    expect(includeContextChild(parent.replies.pages.topAll.comments, child)).toEqual([target, sibling]);
    const refreshed = [{ ...target, updatedAt: 2 }, sibling];
    expect(includeContextChild(refreshed, child)).toBe(refreshed);
    expect(includeContextChild(refreshed, undefined)).toBe(refreshed);
  });

  it('terminates on a malformed cyclic page or parent chain', () => {
    const root = { cid: 'root', parentCid: 'op', replies: { pages: { best: { comments: [] as unknown[] } } } };
    root.replies.pages.best.comments.push(root, target);
    const post = { cid: 'op', replies: { pages: { best: { comments: [root] } } } };
    expect(getReplyContext(target, post, Number.MAX_SAFE_INTEGER).root).toBe(root);
  });
});
