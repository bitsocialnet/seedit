import { describe, expect, it } from 'vitest';
import { findContextParentCid } from './cid-utils';
import { getPostContextDepth } from './view-utils';

describe('reply permalink depth', () => {
  const params = { communityAddress: 'example.bso', commentCid: 'target' };
  const pathname = '/s/example.bso/comments/target';
  it('accepts a positive decimal integer in a comment permalink', () => {
    expect(getPostContextDepth(pathname, params, '?other=2&context=15')).toBe(15);
    expect(getPostContextDepth('/inbox', params, '?context=2')).toBe(0);
    for (const context of ['', '-2', '0', '1.5', 'Infinity', '0xff', '2e3', '9007199254740992']) {
      expect(getPostContextDepth(pathname, params, '?context=' + context)).toBe(0);
    }
  });

  it('stops at a top-level reply, missing page, or incomplete sort', () => {
    const root = { cid: 'root', parentCid: 'op', replies: { pages: { best: { comments: [{ cid: 'target' }] } } } };
    const post = { cid: 'op', replies: { pages: { topAll: {}, best: { comments: [root] } } } };
    expect(findContextParentCid('target', post, Number.MAX_SAFE_INTEGER)).toBe('root');
    expect(findContextParentCid('target', post, 0)).toBeUndefined();
    expect(findContextParentCid('root', post, 3)).toBeUndefined();
    expect(findContextParentCid('missing', post, 1)).toBeUndefined();
    expect(findContextParentCid('target', undefined, 1)).toBeUndefined();
  });

  it('terminates on a malformed cyclic page or parent chain', () => {
    const root = { cid: 'root', parentCid: 'target', replies: { pages: { best: { comments: [] as unknown[] } } } };
    root.replies.pages.best.comments.push(root, { cid: 'target', parentCid: 'root' });
    const post = { cid: 'op', replies: { pages: { best: { comments: [root] } } } };
    expect(findContextParentCid('target', post, Number.MAX_SAFE_INTEGER)).toBe('root');
  });
});
