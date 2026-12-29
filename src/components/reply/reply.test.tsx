// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NewCommentsSince } from '../../hooks/use-new-comment';
import Reply from './reply';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  blocked: false,
  mediaInfo: undefined as Record<string, string> | undefined,
  pathname: '/s/example.bso/comments/post-cid',
  repliesByCid: {} as Record<string, Record<string, any>[]>,
  loadMore: undefined as (() => Promise<void>) | undefined,
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAuthorAddress: ({ comment }: { comment: Record<string, any> }) => ({ shortAuthorAddress: comment.author?.address }),
  useBlock: () => ({ blocked: testState.blocked, unblock: vi.fn() }),
  useComment: () => ({}),
  useEditedComment: () => ({}),
  useCommunity: () => ({}),
}));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/lib/utils/index.js', () => ({ flattenCommentsPages: (page?: { comments?: unknown[] }) => page?.comments ?? [] }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { childrenCount?: number }) => (options?.childrenCount === undefined ? key : key + ' ' + options.childrenCount),
    i18n: { language: 'en' },
  }),
}));
vi.mock('react-router-dom', () => ({
  Link: ({ children }: { children: React.ReactNode }) => createElement('a', null, children),
  useLocation: () => ({ pathname: testState.pathname, search: '' }),
  useParams: () => ({ communityAddress: 'example.bso', commentCid: 'post-cid' }),
}));
vi.mock('../../hooks/use-account-comment', () => ({ default: () => undefined }));
vi.mock('../../hooks/use-replies', () => ({
  default: (comment?: { cid?: string }) => ({
    replies: testState.repliesByCid[comment?.cid ?? ''] ?? [],
    loadMore: comment?.cid === 'parent' ? testState.loadMore : undefined,
  }),
}));
vi.mock('../../hooks/use-state-string', () => ({ default: () => '' }));
vi.mock('../../hooks/use-upvote', () => ({ default: () => [false, vi.fn()] }));
vi.mock('../../hooks/use-downvote', () => ({ default: () => [false, vi.fn()] }));
vi.mock('../../hooks/use-comment-media-info', () => ({ useCommentMediaInfo: () => testState.mediaInfo }));
vi.mock('../../lib/utils/media-utils', () => ({
  getCommentGalleryMediaInfos: (gallery?: unknown[]) => gallery ?? [],
  getHasThumbnail: (mediaInfo?: { type: string }) => mediaInfo?.type === 'image',
}));
vi.mock('../../lib/utils/time-utils', () => ({ formatLocalizedUTCTimestamp: () => '', getFormattedTimeAgo: () => '' }));
vi.mock('../comment-edit-form', () => ({ default: () => null }));
vi.mock('../loading-ellipsis', () => ({ default: () => null }));
vi.mock('../markdown', () => ({ default: ({ content }: { content: string }) => createElement('p', null, content) }));
vi.mock('../expand-button', () => ({
  default: ({ toggleExpanded }: { toggleExpanded: () => void }) => createElement('span', { 'data-expand-button': '', onClick: toggleExpanded }),
}));
vi.mock('../expando', () => ({
  default: ({ galleryMediaInfos = [] }: { galleryMediaInfos?: { url: string }[] }) =>
    createElement('div', { 'data-expando': galleryMediaInfos.map(({ url }) => url).join(' ') }),
}));
vi.mock('../flair', () => ({
  default: ({ flair, author }: { flair: { text: string }; author?: boolean }) => (author ? createElement('span', { 'data-author-flair': '' }, flair.text) : null),
}));
vi.mock('../label', () => ({ default: ({ text }: { text: string }) => createElement('span', { 'data-label': text }, text) }));
vi.mock('../thumbnail', () => ({
  default: ({ isGalleryItem, link, toggleExpanded }: { isGalleryItem?: boolean; link: string; toggleExpanded: () => void }) =>
    createElement('span', { 'data-thumbnail': link, 'data-gallery-item': String(Boolean(isGalleryItem)), onClick: toggleExpanded }),
}));
vi.mock('../comment-tools', () => ({
  default: ({ cid, failed, showReplyForm }: { cid?: string; failed?: boolean; showReplyForm: () => void }) =>
    createElement('button', { 'data-reply-button': cid ?? '', 'data-failed': String(failed), onClick: showReplyForm }, cid),
}));
vi.mock('../reply-form', () => ({
  default: ({ cid }: { cid?: string }) => createElement('textarea', { 'data-reply-draft': cid, defaultValue: '' }),
}));

let container: HTMLDivElement;
let root: Root;
const parent = { cid: 'parent', communityAddress: 'example.bso', postCid: 'post-cid', parentCid: 'post-cid', timestamp: 1, content: 'Parent reply' };
const child = (cid: string) => ({ ...parent, cid, parentCid: 'parent', content: `${cid} reply` });
const render = async () => {
  await act(async () => root.render(createElement(Reply, { reply: parent as any })));
};
const replyOrder = () => Array.from(container.querySelectorAll('[data-reply-button]')).map((element) => element.getAttribute('data-reply-button'));

describe('Nested Reply identity', () => {
  beforeEach(() => {
    testState.blocked = false;
    testState.loadMore = undefined;
    testState.mediaInfo = undefined;
    testState.pathname = '/s/example.bso/comments/post-cid';
    testState.repliesByCid = { parent: [child('first'), child('second')], first: [child('grandchild')] };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it('marks just the nested replies published after the selected visit', async () => {
    testState.repliesByCid.first = [{ ...child('grandchild'), timestamp: 4 }];
    testState.repliesByCid.parent = [
      { ...child('first'), timestamp: 3 },
      { ...child('second'), timestamp: 6, pendingApproval: true },
    ];
    const show = (since?: number) =>
      act(async () =>
        root.render(createElement(NewCommentsSince.Provider, { value: since === undefined ? undefined : { since } }, createElement(Reply, { reply: parent as any }))),
      );
    await show(3);
    expect(Array.from(container.querySelectorAll('strong')).filter((item) => item.textContent === 'new')).toHaveLength(1);
    await show(1);
    expect(Array.from(container.querySelectorAll('strong')).filter((item) => item.textContent === 'new')).toHaveLength(2);
    await show();
    expect(Array.from(container.querySelectorAll('strong')).filter((item) => item.textContent === 'new')).toHaveLength(0);
  });

  it('keeps following the selected reply beyond the usual nesting cutoff', async () => {
    const path = new Map<string, Record<string, unknown>>();
    for (let i = 0; i < 11; i++) path.set(i === 0 ? 'parent' : 'linked-' + (i - 1), { ...child('linked-' + i), parentCid: i === 0 ? 'parent' : 'linked-' + (i - 1) });
    await act(async () => root.render(createElement(Reply, { reply: parent as any, contextPath: path })));
    expect(replyOrder()).toContain('linked-10');
    expect(replyOrder().filter((cid) => cid === 'linked-10')).toHaveLength(1);
  });

  it('counts account-only and pending answers once alongside page-backed children when collapsed', async () => {
    const reply = { ...parent, replies: { comments: [child('first'), child('on-page')] } };
    testState.repliesByCid.parent.push({ ...child('pending'), cid: undefined });
    testState.repliesByCid.parent.push({ ...child('failed'), cid: undefined, index: 2, state: 'failed' });
    await act(async () => root.render(createElement(Reply, { reply: reply as any })));
    const collapse = Array.from(container.querySelectorAll('span')).find((element) => element.textContent === '[–]')!;
    await act(async () => collapse.click());
    expect(container.textContent).toContain('children 4');
  });

  it('loads buffered children only on demand for the requested parent', async () => {
    const loadMore = vi.fn(async () => {});
    testState.loadMore = loadMore;
    await render();
    const buttons = Array.from(container.querySelectorAll('button')).filter((item) => item.textContent === 'load_more');
    expect(buttons).toHaveLength(1);
    await act(async () => buttons[0].click());
    expect(loadMore).toHaveBeenCalledOnce();
  });

  it('keeps nested reply forms and their drafts attached to their CIDs after reorder and prepend', async () => {
    await render();
    await act(async () => {
      (container.querySelector('[data-reply-button="first"]') as HTMLButtonElement).click();
      (container.querySelector('[data-reply-button="grandchild"]') as HTMLButtonElement).click();
    });
    const firstDraft = container.querySelector('[data-reply-draft="first"]') as HTMLTextAreaElement;
    const grandchildDraft = container.querySelector('[data-reply-draft="grandchild"]') as HTMLTextAreaElement;
    firstDraft.value = 'Unsent nested reply';
    grandchildDraft.value = 'Unsent deeper reply';

    testState.repliesByCid.parent = [child('second'), child('first')];
    await render();

    expect(replyOrder()).toEqual(['parent', 'second', 'first', 'grandchild']);
    expect(container.querySelector('[data-reply-draft="first"]')).toBe(firstDraft);
    expect(container.querySelector('[data-reply-draft="grandchild"]')).toBe(grandchildDraft);
    expect(firstDraft.value).toBe('Unsent nested reply');
    expect(grandchildDraft.value).toBe('Unsent deeper reply');

    testState.repliesByCid.parent = [child('newest'), ...testState.repliesByCid.parent];
    await render();

    expect(replyOrder()).toEqual(['parent', 'newest', 'second', 'first', 'grandchild']);
    expect(container.querySelector('[data-reply-draft="first"]')).toBe(firstDraft);
    expect(container.querySelector('[data-reply-draft="grandchild"]')).toBe(grandchildDraft);
    expect(firstDraft.value).toBe('Unsent nested reply');
    expect(grandchildDraft.value).toBe('Unsent deeper reply');
  });

  it('renders separate CID-less children with the same timestamp', async () => {
    testState.repliesByCid = {
      parent: [
        { ...child(''), cid: undefined, content: 'Pending one' },
        { ...child(''), cid: undefined, content: 'Pending two' },
      ],
    };
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await render();

    expect(container.textContent).toContain('Pending one');
    expect(container.textContent).toContain('Pending two');
    expect(container.querySelectorAll('[data-reply-button]')).toHaveLength(3);
    expect(container.querySelectorAll('button time')).toHaveLength(3);
    expect(consoleError.mock.calls.flat().join(' ')).not.toMatch(/same key/);
  });

  it('labels a reply whose publication failed, but not one that only failed to load', async () => {
    testState.repliesByCid = {};
    const labels = () => Array.from(container.querySelectorAll('[data-label]')).map((element) => element.textContent);
    const toolsFailed = () => container.querySelector('[data-failed]')?.getAttribute('data-failed');

    await act(async () => root.render(createElement(Reply, { reply: { ...parent, state: 'failed' } as any })));
    expect(labels()).toEqual([]);
    expect(toolsFailed()).toBe('false');

    await act(async () => root.render(createElement(Reply, { reply: { ...parent, cid: undefined, state: 'failed', publishingState: 'failed', index: 2 } as any })));
    expect(labels()).toEqual(['failed']);
    expect(toolsFailed()).toBe('true');

    const pending = { ...parent, cid: undefined, state: 'pending', index: 2 };
    await act(async () => root.render(createElement(Reply, { reply: pending })));
    expect(labels()).toEqual(['pending']);
    await act(async () => root.render(createElement(Reply, { reply: { ...pending, publishingState: 'cancellation-pending' } })));
    expect(labels()).toEqual([]);

    for (const state of ['unconfirmed', 'failed', 'succeeded']) {
      await act(async () => root.render(createElement(Reply, { reply: { ...parent, cid: undefined, state, index: 2 } })));
      expect(labels()).toEqual([]);
    }
  });

  it('says the author was banned only on the comment the ban was published on', async () => {
    testState.repliesByCid = {};
    const bannedAuthor = { address: 'author.bso', community: { banExpiresAt: 1_900_000_000 } };

    await act(async () => root.render(createElement(Reply, { reply: { ...parent, author: bannedAuthor, authorBanExpiresAt: 1_900_000_000 } as any })));
    expect(container.textContent).toContain('user_banned_for_this_comment');

    await act(async () => root.render(createElement(Reply, { reply: { ...parent, cid: 'other', author: bannedAuthor } as any })));
    expect(container.textContent).not.toContain('user_banned_for_this_comment');
  });

  it('shows why a reply that failed to load is empty, unless the post page shows it as its own comment', async () => {
    testState.repliesByCid = {};
    const failedLoad = { cid: 'top-parent', communityAddress: 'example.bso', state: 'failed', error: new Error('Invalid signature') };

    await act(async () => root.render(createElement(Reply, { reply: failedLoad as any, cidOfReplyWithContext: 'context-reply' })));
    expect(container.textContent).toContain('error: Invalid signature');

    await act(async () => root.render(createElement(Reply, { reply: { ...failedLoad, error: undefined } as any, cidOfReplyWithContext: 'context-reply' })));
    expect(container.textContent).toContain('failed');

    await act(async () => root.render(createElement(Reply, { reply: { ...failedLoad, error: new Error('') } as any, cidOfReplyWithContext: 'context-reply' })));
    expect(container.textContent).toContain('failed');

    await act(async () => root.render(createElement(Reply, { reply: failedLoad as any, isSingleComment: true })));
    expect(container.textContent).not.toContain('Invalid signature');

    const failedPublication = { ...parent, cid: undefined, state: 'failed', publishingState: 'failed', index: 2, error: new Error('publication rejected') };
    await act(async () => root.render(createElement(Reply, { reply: failedPublication as any })));
    expect(container.textContent).not.toContain('publication rejected');
  });

  it('labels only the account reply without a CID as pending, not one that is loading or failed to load', async () => {
    testState.repliesByCid = {};
    const labels = () => Array.from(container.querySelectorAll('[data-label]')).map((element) => element.textContent);

    await act(async () => root.render(createElement(Reply, { reply: { ...parent, cid: undefined, state: 'failed' } as any })));
    expect(labels()).toEqual([]);

    await act(async () => root.render(createElement(Reply, { reply: { ...parent, cid: undefined, state: 'fetching-ipfs' } as any })));
    expect(labels()).toEqual([]);

    await act(async () => root.render(createElement(Reply, { reply: { ...parent, cid: undefined, state: 'pending', index: 1 } as any })));
    expect(labels()).toEqual(['pending']);
  });

  it('renders author flairs next to the author and hides them when collapsed', async () => {
    testState.repliesByCid = {};
    const flairedReply = { ...parent, author: { address: 'askwise.bso', flairs: [{ text: 'bot' }, { text: 'helper' }] } };
    await act(async () => root.render(createElement(Reply, { reply: flairedReply as any })));

    const authorFlairs = () => Array.from(container.querySelectorAll('[data-author-flair]')).map((element) => element.textContent);
    expect(authorFlairs()).toEqual(['bot', 'helper']);

    const collapseButton = Array.from(container.querySelectorAll('span')).find((element) => element.textContent === '[–]') as HTMLSpanElement;
    await act(async () => collapseButton.click());
    expect(authorFlairs()).toEqual([]);
  });

  it('collapses an expanded removed reply again when it gets blocked', async () => {
    testState.repliesByCid = {};
    const removedReply = { ...parent, removed: true };
    const renderRemovedReply = () => act(async () => root.render(createElement(Reply, { reply: removedReply as any })));
    const collapseToggle = (text: string) =>
      Array.from(container.querySelectorAll('span')).find((element) => element.textContent === text) as HTMLSpanElement | undefined;

    await renderRemovedReply();
    expect(collapseToggle('[+]')).toBeDefined();
    await act(async () => collapseToggle('[+]')?.click());
    expect(collapseToggle('[–]')).toBeDefined();

    testState.blocked = true;
    await renderRemovedReply();
    expect(collapseToggle('[+]')).toBeDefined();
  });

  it.each([
    ['iframe', 'https://x.com/example/status/1'],
    ['audio', 'https://example.com/song.mp3'],
  ])('opens an %s embed without a thumbnail from its expand button', async (type, link) => {
    testState.repliesByCid = {};
    testState.mediaInfo = { type, url: link };
    await act(async () => root.render(createElement(Reply, { reply: { ...parent, link } as any })));

    const expandButton = container.querySelector<HTMLSpanElement>('[data-expand-button]');
    expect(expandButton).not.toBeNull();
    expect(container.querySelector('[data-expando]')).toBeNull();
    await act(async () => expandButton?.click());
    expect(container.querySelector('[data-expando]')).not.toBeNull();
  });

  it('shows a thumbnail for each gallery picture of a reply without a link, and opens the gallery from one', async () => {
    testState.repliesByCid = {};
    // the media-utils mock passes the gallery through, so these are already media infos
    const gallery = [
      { type: 'image', url: 'https://example.com/one.png' },
      { type: 'image', url: 'https://example.com/two.png' },
    ];
    await act(async () => root.render(createElement(Reply, { reply: { ...parent, gallery } as any })));

    const thumbnails = Array.from(container.querySelectorAll<HTMLSpanElement>('[data-thumbnail]'));
    expect(thumbnails.map((thumbnail) => thumbnail.getAttribute('data-thumbnail'))).toEqual(gallery.map(({ url }) => url));
    expect(container.querySelector('[data-expand-button]')).toBeNull();
    await act(async () => thumbnails[1].click());
    expect(container.querySelector('[data-expando]')?.getAttribute('data-expando')).toBe('https://example.com/one.png https://example.com/two.png');
  });

  it("marks the gallery's thumbnails as gallery items, which open even when they fail to load, but not the link's", async () => {
    testState.repliesByCid = {};
    testState.mediaInfo = { type: 'image', url: 'https://example.com/link.png' };
    const gallery = [{ type: 'image', url: 'https://example.com/one.png' }];
    await act(async () => root.render(createElement(Reply, { reply: { ...parent, link: 'https://example.com/link.png', gallery } as any })));

    const thumbnails = Array.from(container.querySelectorAll<HTMLSpanElement>('[data-thumbnail]'));
    expect(thumbnails.map((thumbnail) => [thumbnail.getAttribute('data-thumbnail'), thumbnail.getAttribute('data-gallery-item')])).toEqual([
      ['https://example.com/link.png', 'false'],
      ['https://example.com/one.png', 'true'],
    ]);
  });

  it('opens gallery audio, which has no thumbnail, from the expand button', async () => {
    testState.repliesByCid = {};
    const gallery = [{ type: 'audio', url: 'https://example.com/song.mp3' }];
    await act(async () => root.render(createElement(Reply, { reply: { ...parent, gallery } as any })));

    expect(container.querySelector('[data-thumbnail]')).toBeNull();
    await act(async () => container.querySelector<HTMLSpanElement>('[data-expand-button]')?.click());
    expect(container.querySelector('[data-expando]')?.getAttribute('data-expando')).toBe('https://example.com/song.mp3');
  });

  it('shows no gallery on a removed reply', async () => {
    testState.repliesByCid = {};
    const gallery = [{ type: 'image', url: 'https://example.com/one.png' }];
    await act(async () => root.render(createElement(Reply, { reply: { ...parent, gallery, removed: true } as any })));

    expect(container.querySelector('[data-thumbnail]')).toBeNull();
  });

  it('renders author flairs in the inbox byline', async () => {
    testState.pathname = '/inbox';
    testState.repliesByCid = {};
    const flairedReply = { ...parent, author: { address: 'askwise.bso', flairs: [{ text: 'bot' }] } };
    await act(async () => root.render(createElement(Reply, { reply: flairedReply as any, isNotification: true })));

    expect(Array.from(container.querySelectorAll('[data-author-flair]')).map((element) => element.textContent)).toEqual(['bot']);
  });

  it('shows local replies under an inbox notification without giving them notification headers', async () => {
    testState.pathname = '/inbox';
    const inbox = createElement(Reply, { reply: parent as any, isNotification: true, isSingleReply: true });
    testState.repliesByCid = {};
    await act(async () => root.render(inbox));
    expect(replyOrder()).toEqual(['parent']);
    testState.repliesByCid = { parent: [{ ...child('pending'), cid: undefined, index: 0, state: 'pending' }] };
    await act(async () => root.render(createElement(Reply, { reply: parent as any, isNotification: true, isSingleReply: true })));
    expect(container.textContent).toContain('pending reply');
    testState.repliesByCid = { parent: [child('mine')], mine: [child('next')] };
    await act(async () => root.render(createElement(Reply, { reply: parent as any, isNotification: true, isSingleReply: true })));
    expect(replyOrder()).toEqual(['parent', 'mine', 'next']);
    expect(container.textContent?.match(/post_reply/g)).toHaveLength(1);
    expect(container.textContent).not.toContain('pending reply');
  });

  it('keeps profile-only rows separate from inbox conversations', async () => {
    testState.pathname = '/profile';
    await act(async () => root.render(createElement(Reply, { reply: parent as any, isSingleReply: true })));
    expect(replyOrder()).toEqual(['parent']);
  });

  it('shows a 5chan name without its tripcode proof, and the trip only while the proof verifies', async () => {
    testState.repliesByCid = {};
    // Signed by 5chan's createTripcodeDisplayName with the password `hunter2`: an empty name, a normal and a secure trip.
    const displayName =
      '#tc1:nWUoKS0wOjBFohS9iJPuFvBMPKqrTX4TRxUVM5zBf6KoyP2zRr8kc0GvjJJH9PrkHnXkMi0lPM9ojnyqbvUjsuhdqpX2FplLMiO_bSi73Bzs14-ZIFbMRHe4-BWA_cFDDA:sUBZ6FIfRBk9GanPXPt8D-6weFl9iiNbwl3Ej3cOVr2MDuhTfXw6IMp8NHSp_LW1dE-0ElP0BiZLTjbAf3SB0SpE4UwLxIrlmOOmMKvaIOVosqUvtBDn1-dDCm-oSq_5Cg';
    const signed = {
      author: { address: 'anon.bso', displayName },
      communityPublicKey: '12D3KooWJkJYkuVbJQhapcVGpo8oNmsXsKmFRrFqc1SHezZW9fX8',
      content: 'hello >>123',
      parentCid: 'QmParent',
      postCid: 'QmPost',
      timestamp: 1_800_000_100,
    };
    const tripReply = { ...signed, cid: 'QmReply', communityAddress: 'random-nsfw.bso', raw: { comment: signed } };
    const authorLinks = () => Array.from(container.querySelectorAll('a')).map((element) => element.textContent?.trim());

    await act(async () => root.render(createElement(Reply, { reply: tripReply as any })));
    // The verifier loads on demand, and the trip shows once it has.
    await vi.waitFor(() => expect(authorLinks()).toEqual(['!j9z.SNnenn!!cqU1snALHK', 'u/anon.bso']));

    // An edited reply loses its trip, and never shows the proof.
    await act(async () => root.render(createElement(Reply, { reply: { ...tripReply, content: 'edited text' } as any })));
    expect(authorLinks()).toEqual(['anon.bso']);
    expect(container.textContent).not.toContain('#tc1');

    // The proof does not cover a crosspost, and 5chan never publishes one, so a copy that adds one shows no trip.
    const crosspost = { cid: 'QmOther', communityAddress: 'example.bso' };
    await act(async () => root.render(createElement(Reply, { reply: { ...tripReply, crosspost, raw: { comment: { ...signed, crosspost } } } as any })));
    expect(authorLinks()).toEqual(['anon.bso']);
  });
});
