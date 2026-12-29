// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useChallengesStore from '../../stores/use-challenges-store';
import Post from './post';
import styles from './post.module.css';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  pathname: '/s/example.bso/comments/post-cid',
  width: 1200,
  accountId: 'alice',
  abandonVote: vi.fn(),
  markdown: Promise.resolve(),
  thumbnailProps: undefined as Record<string, any> | undefined,
  expandoProps: undefined as Record<string, any> | undefined,
  expandButtonProps: undefined as Record<string, any> | undefined,
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({ id: testState.accountId }),
  useAccountVote: () => ({}),
  useIsAccountComment: () => false,
  usePublishVote: ({ commentCid, onChallenge }: { commentCid: string; onChallenge: (request: object, publication: object) => Promise<void> }) => {
    // Each hook cancels its active vote.
    const latest = React.useRef<string | undefined>(undefined);
    return {
      publishVote: () => {
        latest.current = testState.accountId + '/' + commentCid;
        return onChallenge({ challenges: [] }, { vote: 1, commentCid });
      },
      abandonPublish: async () => testState.abandonVote(latest.current),
    };
  },
  useAuthorAddress: () => ({ shortAuthorAddress: 'author', authorAddressChanged: false }),
  useBlock: () => ({ blocked: false, unblock: vi.fn() }),
  useComment: () => ({}),
  useEditedComment: () => ({}),
  useCommunity: () => ({}),
  useSubscribe: () => ({ subscribe: vi.fn(), subscribed: false }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
vi.mock('react-router-dom', () => ({
  Link: ({ children, to, state }: { children: React.ReactNode; to: string; state?: unknown }) =>
    createElement('a', { 'data-to': to, 'data-state': state === undefined ? undefined : JSON.stringify(state) }, children),
  useLocation: () => ({ pathname: testState.pathname, search: '' }),
  useParams: () => ({ communityAddress: 'example.bso', commentCid: 'post-cid' }),
}));
vi.mock('../../hooks/use-sign-in', () => ({ useRequireSignIn: () => () => true }));
vi.mock('../../hooks/use-downvote', () => ({ default: () => [false, vi.fn()] }));
vi.mock('../../hooks/use-is-mobile', () => ({ default: () => false }));
vi.mock('../../hooks/use-is-nsfw-community', () => ({ useIsNsfwCommunity: () => false }));
vi.mock('../../hooks/use-comment-tripcode', () => ({ default: () => undefined }));
vi.mock('../../hooks/use-prefetch-intent', () => ({ default: () => ({}) }));
vi.mock('../../hooks/use-window-width', () => ({ default: () => testState.width }));
vi.mock('../../lib/utils/time-utils', () => ({ formatLocalizedUTCTimestamp: () => '01 Jan 1970 00:00:01 UTC', getFormattedTimeAgo: () => '1 day ago' }));
vi.mock('../comment-edit-form', () => ({ default: () => createElement('textarea') }));
vi.mock('../comment-tools', () => ({
  default: ({ showCommentEditForm }: { showCommentEditForm: () => void }) => createElement('button', { onClick: showCommentEditForm }, 'Edit'),
}));
vi.mock('../crosspost-preview', () => ({ default: () => null }));
vi.mock('../expand-button', () => ({
  default: (props: Record<string, any>) => {
    testState.expandButtonProps = props;
    return null;
  },
}));
vi.mock('../markdown', () => ({ loadMarkdown: () => testState.markdown }));
vi.mock('../thumbnail', () => ({
  default: (props: Record<string, any>) => {
    testState.thumbnailProps = props;
    return null;
  },
}));
vi.mock('../expando', () => ({
  default: (props: Record<string, any>) => {
    testState.expandoProps = props;
    return createElement('video');
  },
}));

const imageLink = 'https://i.example.com/photo.png';
const imagePost = {
  cid: 'post-cid',
  communityAddress: 'example.bso',
  timestamp: 1,
  title: 'Interesting photo',
  content: 'Look at this',
  link: imageLink,
  linkWidth: 800,
  linkHeight: 600,
  author: { address: 'author.bso' },
};

let container: HTMLDivElement;
let root: Root;

const render = async (post: Record<string, any>) => {
  await act(async () => root.render(createElement(Post, { post: post as any })));
};

describe('Post content and media', () => {
  beforeEach(() => {
    testState.pathname = '/s/example.bso/comments/post-cid';
    testState.width = 1200;
    testState.markdown = Promise.resolve();
    testState.thumbnailProps = undefined;
    testState.expandoProps = undefined;
    testState.expandButtonProps = undefined;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    testState.accountId = 'alice';
    testState.abandonVote.mockClear();
    useChallengesStore.setState({ challenges: [] });
  });

  it('keeps the first post flair by the title with one disclosure for every other visible flair', async () => {
    const first = { text: 'News' };
    await render({ ...imagePost, flair: first, flairs: [first, null, { text: {} }, { text: 'Expired', expiresAt: 1 }, { text: 'Guides' }, { text: 'Science' }] });
    const more = container.querySelector('button[popovertarget]');
    expect(more?.textContent).toBe('+2');
    const popup = document.getElementById(more!.getAttribute('popovertarget')!);
    expect(popup?.getAttribute('popover')).toBe('auto');
    expect(Array.from(popup!.querySelectorAll('[role="listitem"]'), (el) => el.textContent)).toEqual(['News', 'Guides', 'Science']);
    await render({ ...imagePost, flair: first });
    expect(container.textContent).toContain('News');
    expect(container.querySelector('button[popovertarget]')).toBeNull();
  });

  it('lets readers show the full date and return to the relative time without leaving the post', async () => {
    await render(imagePost);
    const time = container.querySelector('button time')!;
    expect(time?.textContent).toBe('1 day ago');
    await act(async () => time.parentElement!.click());
    expect(time.textContent).toBe('01 Jan 1970 00:00:01 UTC');
    await act(async () => time.parentElement!.click());
    expect(time.textContent).toBe('1 day ago');
  });

  it.each([
    ['alice', 'different-post'],
    ['bob', imagePost.cid],
  ])('keeps the queued vote when the controls switch to %s on %s', async (accountId, cid) => {
    const upvote = () => container.querySelector<HTMLElement>(`.${styles.arrowUp}`)!;
    await render(imagePost);
    const original = upvote();
    await act(() => original.click());
    await render({ ...imagePost, replyCount: 3 });
    expect(upvote()).toBe(original);

    testState.accountId = accountId;
    await render({ ...imagePost, cid });
    await act(() => upvote().click());
    await useChallengesStore.getState().abandonCurrentChallenge();
    expect(testState.abandonVote).toHaveBeenCalledExactlyOnceWith('alice/post-cid');
    await useChallengesStore.getState().abandonCurrentChallenge();
    expect(testState.abandonVote).toHaveBeenLastCalledWith(`${accountId}/${cid}`);
  });

  it('preserves media, expansion and unsaved edits when switching accounts', async () => {
    await render(imagePost);
    await act(async () => testState.expandButtonProps!.toggleExpanded());
    const upvote = () => container.querySelector<HTMLElement>(`.${styles.arrowUp}`)!;
    const firstArrow = upvote();
    const media = container.querySelector('video');
    expect(media).not.toBeNull();
    testState.accountId = 'bob';
    await render({ ...imagePost });
    const nextArrow = upvote();
    expect(nextArrow).not.toBe(firstArrow);
    expect(container.querySelector('video')).toBe(media);
    expect(testState.expandoProps?.expanded).toBe(false);

    await act(() =>
      Array.from(container.querySelectorAll('button'))
        .find((button) => button.textContent === 'Edit')!
        .click(),
    );
    const editor = container.querySelector('textarea')!;
    editor.value = 'unfinished';
    testState.accountId = 'alice';
    await render({ ...imagePost });
    expect(upvote()).not.toBe(nextArrow);
    expect(container.querySelector('textarea')).toBe(editor);
    expect(editor.value).toBe('unfinished');
  });

  it.each([1200, 390])('defers the feed body until first expansion and retains it on collapse at %i px', async (width) => {
    testState.pathname = '/hot';
    testState.width = width;
    const post = { ...imagePost, spoiler: true };
    await render(post);
    expect(testState.expandoProps).toMatchObject({ expanded: false, showContent: false });

    const toggle = () => act(async () => testState.expandButtonProps!.toggleExpanded());
    await render({ ...post, content: 'Edited body' });
    await toggle();
    expect(testState.expandoProps).toMatchObject({ expanded: true, showContent: true, content: 'Edited body', previewImageLinks: true });
    expect(testState.expandoProps?.spoiler).toBeTruthy();

    await toggle();
    expect(testState.expandoProps).toMatchObject({ expanded: false, showContent: true });
    await render({ ...post, removed: true, reason: 'Off topic' });
    await toggle();
    expect(testState.expandoProps).toMatchObject({ expanded: true, showContent: true, content: '[removed]', modEditReason: 'Off topic' });
  });

  it('keeps the body unmounted when a second toggle cancels a pending expansion', async () => {
    testState.pathname = '/hot';
    const chunk = Promise.withResolvers<void>();
    testState.markdown = chunk.promise;
    await render(imagePost);
    const toggle = () => act(async () => testState.expandButtonProps!.toggleExpanded());
    await toggle();
    expect(testState.expandoProps).toMatchObject({ expanded: false, showContent: false });
    await toggle();
    await act(async () => chunk.resolve());
    expect(testState.expandoProps).toMatchObject({ expanded: false, showContent: false });

    await toggle();
    expect(testState.expandoProps).toMatchObject({ expanded: true, showContent: true });
  });

  it('renders the body immediately on an auto-expanded post page', async () => {
    await render(imagePost);
    expect(testState.expandoProps).toMatchObject({ expanded: true, showContent: true, content: imagePost.content });
  });

  it('shows the link and media of a post that is not deleted', async () => {
    await render(imagePost);

    expect(testState.thumbnailProps).toMatchObject({ link: imageLink, commentMediaInfo: { type: 'image', url: imageLink } });
    expect(testState.expandoProps).toMatchObject({ link: imageLink, commentMediaInfo: { type: 'image', url: imageLink } });
    expect(container.querySelector(`a[href="${imageLink}"]`)?.textContent).toBe('Interesting photo');
  });

  it('keeps the title but hides the link and media once the author deletes the post', async () => {
    await render({ ...imagePost, deleted: true });

    expect(testState.thumbnailProps).toMatchObject({ link: undefined, linkWidth: undefined, linkHeight: undefined, commentMediaInfo: undefined, isText: true });
    expect(testState.expandoProps).toMatchObject({ link: undefined, commentMediaInfo: undefined, content: '[deleted]' });
    expect(container.querySelector(`a[href="${imageLink}"]`)).toBeNull();
    expect(container.innerHTML).not.toContain('i.example.com');
    expect(container.textContent).toContain('Interesting photo');
  });

  it('shows the gallery of a post, after its link', async () => {
    const gallery = [
      { url: 'https://i.example.com/one.png', htmlTagName: 'img', width: 400, height: 200 },
      { url: 'https://i.example.com/two.mp4', htmlTagName: 'video' },
    ];
    await render({ ...imagePost, gallery });

    // the link stays the post's thumbnail and first media
    expect(testState.thumbnailProps).toMatchObject({ link: imageLink, commentMediaInfo: { type: 'image', url: imageLink } });
    expect(testState.expandoProps).toMatchObject({
      link: imageLink,
      galleryMediaInfos: [
        { type: 'image', url: gallery[0].url },
        { type: 'video', url: gallery[1].url },
      ],
    });
  });

  it('shows a post whose only payload is a gallery', async () => {
    const gallery = [{ url: 'https://i.example.com/one.png', htmlTagName: 'img', width: 400, height: 200 }];
    await render({ ...imagePost, content: undefined, link: undefined, linkWidth: undefined, linkHeight: undefined, gallery });

    expect(testState.thumbnailProps).toMatchObject({
      commentMediaInfo: { type: 'image', url: gallery[0].url },
      isText: false,
      linkWidth: 400,
      linkHeight: 200,
    });
    expect(testState.expandButtonProps).toMatchObject({ hasGallery: true });
    expect(testState.expandoProps).toMatchObject({ galleryMediaInfos: [{ type: 'image', url: gallery[0].url }] });
  });

  it('hides the gallery once the author deletes the post', async () => {
    await render({ ...imagePost, deleted: true, gallery: [{ url: 'https://i.example.com/one.png', htmlTagName: 'img' }] });

    expect(testState.thumbnailProps).toMatchObject({ commentMediaInfo: undefined, isText: true });
    expect(testState.expandoProps?.galleryMediaInfos ?? []).toEqual([]);
  });
});

describe('Post byline', () => {
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('links the author to their profile, carrying the post their history starts from', async () => {
    await render(imagePost);
    const authorLink = container.querySelector('a[data-to="/u/author.bso"]');
    expect(authorLink).not.toBeNull();
    expect(JSON.parse(authorLink!.getAttribute('data-state')!)).toEqual({ commentCid: 'post-cid' });
  });
});
