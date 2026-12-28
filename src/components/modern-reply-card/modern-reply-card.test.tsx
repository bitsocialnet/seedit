// @vitest-environment jsdom

import { act, useSyncExternalStore } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import ModernReplyCard from './modern-reply-card';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const fixture = vi.hoisted(() => ({ own: [] as Comment[], post: { cid: 'post', locked: false }, read: vi.fn(), listeners: new Set<() => void>() }));
const setOwn = (own: Comment[]) =>
  act(async () => {
    fixture.own = own;
    for (const listener of fixture.listeners) listener();
  });
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({ author: { address: 'author' } }),
  useAccountComments: (options: unknown) => {
    fixture.read(options);
    const accountComments = useSyncExternalStore(
      (listener) => {
        fixture.listeners.add(listener);
        return () => fixture.listeners.delete(listener);
      },
      () => fixture.own,
    );
    return { accountComments };
  },
  useAuthorAddress: () => ({}),
  useCommunity: () => ({}),
  useComment: () => fixture.post,
  useEditedComment: () => ({}),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
vi.mock('react-router-dom', () => ({ Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));
vi.mock('../../hooks/use-community-display-name', () => ({ useCommunityLink: () => ({ name: 'community', path: '/s/community' }) }));
vi.mock('../modern-actions', () => ({ ModernFailedPublishNotice: () => null, ModernVoteButtons: () => null, ModernShareButton: () => null }));
vi.mock('../modern-comment-menu', () => ({ default: () => null, ModernApprovalBar: () => null }));
vi.mock('../modern-author-avatar', () => ({ default: () => null }));
vi.mock('../modern-community-avatar', () => ({ default: () => null }));
vi.mock('../modern-layout', () => ({ modernStyles: {} }));
vi.mock('../modern-reply-form', () => ({
  default: ({ cid, onClose }: { cid: string; onClose: () => void }) => (
    <button data-draft={cid} onClick={onClose}>
      close
    </button>
  ),
}));
vi.mock('../markdown', () => ({ default: ({ content }: { content: string }) => <p>{content}</p> }));

const notification = { cid: 'notification', communityAddress: 'example.bso', postCid: 'post', content: 'Question', timestamp: 1 } as Comment;
let container: HTMLDivElement;
let root: Root;
const render = (unread = false) => act(async () => root.render(<ModernReplyCard reply={{ ...notification }} label='post_reply' unread={unread} />));

describe('ModernReplyCard inbox conversation', () => {
  beforeEach(() => {
    fixture.read.mockClear();
    fixture.own = [];
    fixture.post.locked = false;
    container = document.createElement('div');
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('shows a pending then published account reply under the notification that received it', async () => {
    await render(true);
    expect(fixture.read).toHaveBeenCalledWith({ parentCid: 'notification' });
    await act(async () => container.querySelector('button')!.click());
    const close = container.querySelector<HTMLButtonElement>('[data-draft="notification"]')!;
    await act(async () => close.click());
    await render(false);
    await setOwn([{ ...notification, cid: undefined, index: 1, parentCid: 'notification', content: 'Answer', state: 'pending' }]);
    expect(container.textContent).toContain('Answer');
    expect(container.textContent).toContain('pending');
    await setOwn([{ ...fixture.own[0], cid: 'published', state: 'succeeded' }]);
    expect(container.textContent?.match(/Answer/g)).toHaveLength(1);
    expect(container.textContent).not.toContain('pending');
    expect(container.textContent?.match(/post_reply/g)).toHaveLength(1);
    expect(container.querySelectorAll('button')).toHaveLength(1);
  });

  it('does not open a composer under a locked post or load account replies on profile rows', async () => {
    await act(async () => root.render(<ModernReplyCard reply={notification} />));
    expect(fixture.read).not.toHaveBeenCalled();
    expect(container.querySelector('button')).toBeNull();
    fixture.post.locked = true;
    await render();
    expect(container.querySelector('button')).toBeNull();
  });
});
