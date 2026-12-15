// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import { PostMeta } from './modern-post-card';
import ModernReplyCard from '../modern-reply-card';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const KEY = '12D3KooWCm8hzun1TM8VqVowUqkE8CYsYAE6LzMCoXRsq8ZaYUEu';
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAuthorAddress: () => ({ authorAddress: KEY, shortAuthorAddress: 'Cm8hzun1TM8V' }),
  useCommunity: (options?: { community: { publicKey?: string } }) =>
    options?.community.publicKey === KEY
      ? { updatedAt: 1, raw: { communityIpfs: { updatedAt: 1, suggested: { uiType: 'author', avatarUrl: 'https://example.com/avatar.png' } } } }
      : {},
  useComment: () => undefined,
  useEditedComment: () => ({}),
  useBlock: () => ({}),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
vi.mock('react-router-dom', () => ({ Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a> }));
vi.mock('../../hooks/use-community-display-name', () => ({ useCommunityLink: () => ({ name: 'community', path: '/s/community' }) }));
vi.mock('../../hooks/use-comment-media-info', () => ({ useCommentMediaInfo: () => undefined }));
vi.mock('../../hooks/use-post-obscuring', () => ({ default: () => ({}) }));
vi.mock('../../hooks/use-prefetch-intent', () => ({ default: () => ({}) }));
vi.mock('../modern-actions', () => ({ ModernFailedPublishNotice: () => null, ModernShareButton: () => null, ModernVoteButtons: () => null }));
vi.mock('../modern-comment-menu', () => ({ default: () => null, ModernApprovalBar: () => null }));
vi.mock('../modern-layout', () => ({ modernStyles: {} }));
vi.mock('../markdown', () => ({ default: () => null }));

const comment = {
  cid: 'comment',
  communityAddress: 'community.bso',
  timestamp: 1,
  author: { address: 'spoof.bso' },
  signature: { type: 'ed25519', publicKey: 'K78ZChw9hQ839Qj5DcmWUP/OSd+oFi/XIQHEjCmv8Zo' },
} as Comment;
let root: Root;
let container: HTMLDivElement;

describe('modern post and reply author bylines', () => {
  beforeEach(() => {
    container = document.createElement('div');
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
  });
  // A post in a community's feed shows its author; the post page does too, on a line of its own without an avatar.
  it.each(['post', 'reply'] as const)('shows the %s avatar in its verified author link', async (surface) => {
    await act(async () => root.render(surface === 'post' ? <PostMeta post={comment} showCommunity={false} inFeed /> : <ModernReplyCard reply={comment} />));
    const authorLink = container.querySelector(`a[href="/u/${KEY}"]`);
    expect(authorLink?.querySelector('img')?.getAttribute('src')).toBe('https://example.com/avatar.png');
    expect(container.querySelector('a[href="/u/spoof.bso"]')).toBeNull();
  });

  it('links the verified author on the post page, without an avatar', async () => {
    await act(async () => root.render(<PostMeta post={comment} showCommunity={false} />));
    const authorLink = container.querySelector(`a[href="/u/${KEY}"]`);
    expect(authorLink).not.toBeNull();
    expect(authorLink?.querySelector('img')).toBeNull();
    expect(container.querySelector('a[href="/u/spoof.bso"]')).toBeNull();
  });
});
