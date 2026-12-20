import { describe, expect, it } from 'vitest';
import {
  getAboutLink,
  getPendingPostKey,
  getPendingPostRedirect,
  getProfileLinkState,
  getProfilePath,
  getProfileTab,
  isCommunitiesDirectoryAboutView,
  isCommunitiesDirectoryView,
  isPendingPostPath,
  isProfileHiddenView,
} from './view-utils';

describe('isCommunitiesDirectoryView', () => {
  it('matches the directory index and individual directories only', () => {
    expect(isCommunitiesDirectoryView('/communities/directories')).toBe(true);
    expect(isCommunitiesDirectoryView('/communities/directories/askseedit')).toBe(true);
    expect(isCommunitiesDirectoryView('/communities/directories/askseedit/about')).toBe(true);
    expect(isCommunitiesDirectoryView('/communities/directories-extra')).toBe(false);
    expect(isCommunitiesDirectoryView('/communities/vote')).toBe(false);
  });
});

describe('directory about views', () => {
  it('recognizes only directory about routes', () => {
    expect(isCommunitiesDirectoryAboutView('/communities/directories/about')).toBe(true);
    expect(isCommunitiesDirectoryAboutView('/communities/directories/askseedit/about')).toBe(true);
    expect(isCommunitiesDirectoryAboutView('/communities/directories/askseedit')).toBe(false);
  });

  it('links the directory index and candidate list to their own mobile sidebar views', () => {
    expect(getAboutLink('/communities/directories', {})).toBe('/communities/directories/about');
    expect(getAboutLink('/communities/directories/askseedit', { directoryCode: 'askseedit' })).toBe('/communities/directories/askseedit/about');
  });
});

describe('getPendingPostRedirect', () => {
  const postA = getPendingPostKey({ timestamp: 1000, communityAddress: 'example.bso' });
  const postB = getPendingPostKey({ timestamp: 2000, communityAddress: 'example.bso' });

  it('identifies a pending post only once it has a timestamp', () => {
    expect(getPendingPostKey(undefined)).toBeUndefined();
    expect(getPendingPostKey({})).toBeUndefined();
    expect(postA).toBeDefined();
    expect(postA).not.toBe(getPendingPostKey({ timestamp: 1000, communityAddress: 'other.bso' }));
  });

  it('distinguishes same-second submissions but keeps the key through publication and edits', () => {
    const post = { timestamp: 1000, communityAddress: 'example.bso', title: 'hello', content: 'first' };
    const key = getPendingPostKey(post);
    expect(key).not.toBe(getPendingPostKey({ ...post, content: 'second' }));
    expect(key).toBe(getPendingPostKey({ ...post, cid: 'published', index: 1, content: 'edit', original: post }));
  });

  it('keeps rendering a valid pending post and a regular post route', () => {
    expect(getPendingPostRedirect({}, { accountCommentIndex: '1', key: postA }, true)).toBeUndefined();
    expect(getPendingPostRedirect({ accountCommentIndex: '1', key: postA }, { accountCommentIndex: '1', key: postA }, true)).toBeUndefined();
    expect(getPendingPostRedirect({}, {}, true)).toBeUndefined();
  });

  it('goes back when the rendered pending post is deleted and the index becomes invalid', () => {
    expect(getPendingPostRedirect({ accountCommentIndex: '1', key: postA }, { accountCommentIndex: '1', key: undefined }, false)).toBe('back');
  });

  it('goes back when a later account comment shifts into the rendered index', () => {
    expect(getPendingPostRedirect({ accountCommentIndex: '0', key: postA }, { accountCommentIndex: '0', key: postB }, true)).toBe('back');
  });

  it('shows not found for an invalid index that was never rendered', () => {
    expect(getPendingPostRedirect({}, { accountCommentIndex: '99', key: undefined }, false)).toBe('not-found');
    expect(getPendingPostRedirect({ accountCommentIndex: '1', key: postA }, { accountCommentIndex: '99', key: undefined }, false)).toBe('not-found');
  });

  it('does not treat a rendered index without a comment key as rendered', () => {
    expect(getPendingPostRedirect({ accountCommentIndex: '1', key: undefined }, { accountCommentIndex: '1', key: postA }, true)).toBeUndefined();
    expect(getPendingPostRedirect({ accountCommentIndex: '1', key: undefined }, { accountCommentIndex: '1', key: undefined }, false)).toBe('not-found');
  });
});

describe('isPendingPostPath', () => {
  it('matches an account comment pending page and none of the other profile pages', () => {
    for (const pathname of ['/profile/0', '/profile/12', '/profile/12/', '/profile/not-an-index']) expect(isPendingPostPath(pathname)).toBe(true);
    for (const pathname of [
      '/profile',
      '/profile/about',
      '/profile/upvoted',
      '/profile/downvoted',
      '/profile/hidden',
      '/profile/saved',
      '/profile/comments',
      '/profile/submitted',
      '/profile/12/about',
      '/u/profile/12',
    ]) {
      expect(isPendingPostPath(pathname)).toBe(false);
    }
  });

  it('ignores case, as the router does', () => {
    expect(isPendingPostPath('/PROFILE/7')).toBe(true);
    expect(isPendingPostPath('/Profile/ABOUT')).toBe(false);
  });
});

describe('profile routes', () => {
  it('builds a profile path for each tab', () => {
    expect(getProfilePath('alice.bso')).toBe('/u/alice.bso');
    expect(getProfilePath('alice.bso', 'overview')).toBe('/u/alice.bso');
    expect(getProfilePath('alice.bso', 'saved')).toBe('/u/alice.bso/saved');
  });

  it('reads the tab from a profile path or a /profile path', () => {
    expect(getProfileTab('/u/alice.bso')).toBe('overview');
    expect(getProfileTab('/u/alice.bso/comments')).toBe('comments');
    expect(getProfileTab('/u/alice.bso/unknown')).toBe('overview');
    expect(getProfileTab('/profile/upvoted')).toBe('upvoted');
    expect(getProfileTab('/profile')).toBe('overview');
    expect(getProfileTab('/s/alice.bso/hidden')).toBe('overview');
    expect(isProfileHiddenView('/u/alice.bso/hidden')).toBe(true);
    expect(isProfileHiddenView('/u/alice.bso/saved')).toBe(false);
  });

  it('carries the comment a profile link was opened from', () => {
    expect(getProfileLinkState('cid')).toEqual({ commentCid: 'cid' });
    expect(getProfileLinkState(undefined)).toBeUndefined();
  });

  it("links a profile's about page to the profile", () => {
    expect(getAboutLink('/u/alice.bso/comments', { authorAddress: 'alice.bso' })).toBe('/u/alice.bso');
  });
});
