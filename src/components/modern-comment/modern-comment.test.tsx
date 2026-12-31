// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NewCommentsSince } from '../../hooks/use-new-comment';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import { loadMarkdown } from '../markdown';
import ModernComment from './modern-comment';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  roles: {} as Record<string, { role: string }>,
  authorAddress: 'them.bso',
  avatarUrl: undefined as string | undefined,
  loadMore: undefined as (() => Promise<void>) | undefined,
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({ author: { address: 'me.bso' } }),
  useAuthorAddress: () => ({ authorAddress: testState.authorAddress, shortAuthorAddress: 'them' }),
  useBlock: () => ({ blocked: false, unblock: vi.fn() }),
  useCommunity: () => ({
    roles: testState.roles,
    updatedAt: 1,
    raw: { communityIpfs: { updatedAt: 1, suggested: { uiType: 'author', avatarUrl: testState.avatarUrl } } },
  }),
  useEditedComment: () => ({ editedComment: undefined }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
vi.mock('react-router-dom', () => ({
  Link: ({ children, to, state }: { children: React.ReactNode; to: string; state?: unknown }) =>
    createElement('a', { href: to, 'data-state': state === undefined ? undefined : JSON.stringify(state) }, children),
}));
vi.mock('../../hooks/use-comment-media-info', () => ({ useCommentMediaInfo: () => undefined }));
vi.mock('../../hooks/use-comment-tripcode', () => ({ default: () => undefined }));
vi.mock('../../hooks/use-post-obscuring', () => ({ default: () => ({ obscuredLabel: undefined, reveal: vi.fn() }) }));
vi.mock('../../hooks/use-replies', () => ({
  default: (comment: Comment) =>
    comment.cid === 'reply' && testState.loadMore ? { replies: [{ ...comment, cid: 'child', parentCid: 'reply' }], loadMore: testState.loadMore } : { replies: [] },
}));
vi.mock('../../hooks/use-state-string', () => ({ default: () => undefined }));
// The actions have their own behavior; which of them the comment shows is what is under test.
vi.mock('../modern-actions', () => ({
  ModernFailedPublishNotice: () => null,
  ModernShareButton: () => createElement('span', { 'data-part': 'share' }),
  ModernVoteButtons: () => createElement('span', { 'data-part': 'votes' }),
}));
vi.mock('../modern-comment-menu', () => ({ default: () => createElement('span', { 'data-part': 'menu' }), ModernApprovalBar: () => null, ModernEditForm: () => null }));
vi.mock('../../hooks/use-directory-registry', () => ({ useDirectoryRegistry: () => ({ codes: [], settled: true }) }));
vi.mock('../modern-icons', () => ({ CommentIcon: () => null, MinusIcon: () => null, PinIcon: () => null, PlusIcon: () => null }));
vi.mock('../modern-layout', () => ({ modernStyles: {} }));
vi.mock('../modern-post-card', () => ({
  PostMedia: () => null,
  PostGallery: ({ gallery, compact }: { gallery?: unknown[]; compact?: boolean }) =>
    gallery ? createElement('span', { 'data-gallery': gallery.length, 'data-compact': String(compact) }) : null,
}));
vi.mock('../modern-reply-form', () => ({ default: () => null }));

let container: HTMLDivElement;
let root: Root;

const reply = { cid: 'reply', communityAddress: 'a.bso', parentCid: 'post', postCid: 'post', timestamp: 1, author: { address: 'them.bso' } };
const render = (comment: Partial<Comment>) =>
  act(async () => root.render(createElement(ModernComment, { reply: { ...reply, ...comment } as Comment, depth: 0, canReply: true, canVote: true })));
const parts = () => Array.from(container.querySelectorAll('[data-part]')).map((element) => element.getAttribute('data-part'));
// a removed or deleted reply without replies starts collapsed
const expand = () => act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="show"]')!.click());

describe('ModernComment actions', () => {
  beforeEach(() => {
    testState.roles = {};
    testState.authorAddress = 'them.bso';
    testState.avatarUrl = undefined;
    testState.loadMore = undefined;
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('marks a published reply once and skips pending, removed and older replies', async () => {
    const show = (fields: Partial<Comment>) =>
      act(async () =>
        root.render(
          createElement(
            NewCommentsSince.Provider,
            { value: { since: 2, authorAddress: 'reader.bso' } },
            createElement(ModernComment, { reply: { ...reply, timestamp: 3, ...fields }, depth: 0, canReply: true, canVote: true }),
          ),
        ),
      );
    await show({});
    expect(Array.from(container.querySelectorAll('span')).filter((item) => item.textContent === 'new')).toHaveLength(1);
    for (const fields of [{ cid: undefined }, { pendingApproval: true }, { removed: true }, { timestamp: 2 }, { author: { address: 'reader.bso' } }]) {
      await show(fields);
      expect(Array.from(container.querySelectorAll('span')).filter((item) => item.textContent === 'new')).toHaveLength(0);
    }
  });

  it('keeps a linked reply eight levels down visible past the usual Continue thread limit', async () => {
    const path = new Map<string, Comment>();
    for (let i = 0; i < 8; i++) path.set(i === 0 ? 'reply' : 'linked-' + (i - 1), { ...reply, cid: 'linked-' + i, parentCid: i === 0 ? 'reply' : 'linked-' + (i - 1) });
    await act(async () => root.render(createElement(ModernComment, { reply, contextPath: path, depth: 0, canReply: true, canVote: true })));
    expect(container.querySelectorAll('[data-part="menu"]')).toHaveLength(9);
  });

  it('loads buffered children only on demand for the requested parent', async () => {
    const loadMore = vi.fn(async () => {});
    testState.loadMore = loadMore;
    await render({});
    const buttons = Array.from(container.querySelectorAll('button')).filter((item) => item.textContent === 'load_more');
    expect(buttons).toHaveLength(1);
    await act(async () => buttons[0].click());
    expect(loadMore).toHaveBeenCalledOnce();
  });

  it('shows published author flairs without revealing them for removed replies', async () => {
    const author = { address: 'artist.bso', flairs: [{ text: 'artist' }, { text: 'expired', expiresAt: 1 }] };
    await render({ author });
    expect(container.textContent).toContain('artist');
    expect(container.textContent).not.toContain('expired');
    await render({ author, removed: true });
    expect(container.textContent).not.toContain('artist');
  });

  it('shows the votes, share and menu on a published reply', async () => {
    await render({});
    expect(parts()).toEqual(['votes', 'share', 'menu']);
  });

  it('hides a previous moderation reason on an approved reply', async () => {
    await loadMarkdown();
    await render({ content: 'Visible reply', pendingApproval: false, removed: false, reason: '[AI moderation](https://example.com/moderation)' });

    expect(container.textContent).not.toContain('mod_edit_reason');
    expect(container.textContent).toContain('Visible reply');
    expect(container.textContent).not.toContain('AI moderation');
  });

  it('renders a removal reason with clickable links', async () => {
    await loadMarkdown();
    await render({ removed: true, reason: '[AI moderation](https://example.com/moderation)' });
    await expand();

    const reasonLink = container.querySelector('a[href="https://example.com/moderation"]');
    expect(container.textContent).toContain('mod_edit_reason');
    expect(reasonLink?.textContent).toBe('AI moderation');
  });

  it('shows the gallery of a reply at comment size, and not once the reply is removed', async () => {
    const gallery = [{ url: 'https://example.com/one.png', htmlTagName: 'img' }];
    await render({ gallery });
    expect(container.querySelector('[data-gallery="1"]')?.getAttribute('data-compact')).toBe('true');

    await render({ gallery, removed: true });
    await expand();
    expect(container.querySelector('[data-gallery]')).toBeNull();
  });

  it("keeps only the menu on a removed reply for the community's moderators", async () => {
    testState.roles = { 'me.bso': { role: 'moderator' } };
    await render({ removed: true });
    await expand();
    expect(parts()).toEqual(['menu']);
  });

  it('shows no actions on a removed reply to anyone else, or on a deleted one', async () => {
    await render({ removed: true });
    await expand();
    expect(parts()).toEqual([]);

    testState.roles = { 'me.bso': { role: 'moderator' } };
    await render({ removed: true, deleted: true });
    expect(parts()).toEqual([]);
  });
});

describe('ModernComment byline', () => {
  beforeEach(() => {
    testState.roles = {};
    testState.authorAddress = 'them.bso';
    testState.avatarUrl = undefined;
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('links the author to their profile, carrying the reply their history starts from', async () => {
    await render({});
    const authorLink = container.querySelector('a[href="/u/them.bso"]');
    expect(authorLink).not.toBeNull();
    expect(JSON.parse(authorLink!.getAttribute('data-state')!)).toEqual({ commentCid: 'reply' });
  });
  it('keeps a cached profile avatar beside the author and links to the verified signer instead of a claimed name', async () => {
    testState.authorAddress = '12D3KooWCm8hzun1TM8VqVowUqkE8CYsYAE6LzMCoXRsq8ZaYUEu';
    testState.avatarUrl = 'https://example.com/profile.png';
    await render({ author: { address: 'spoof.bso' }, signature: { type: 'ed25519', publicKey: 'K78ZChw9hQ839Qj5DcmWUP/OSd+oFi/XIQHEjCmv8Zo' } } as Partial<Comment>);
    const authorLink = container.querySelector(`a[href="/u/${testState.authorAddress}"]`);
    expect(authorLink?.querySelector('img')?.getAttribute('src')).toBe(testState.avatarUrl);
    expect(container.querySelector('a[href="/u/spoof.bso"]')).toBeNull();
  });
});
