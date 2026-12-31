// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PostActions, PostGallery, PostHeader, PostMedia, PostTags } from './modern-post-card';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({ startCrosspost: vi.fn() as (() => void) | undefined }));

// The card's data hooks and the controls inside it are not under test: only which of them the card shows.
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAuthorAddress: ({ comment }: { comment: { author?: { address?: string } } }) => ({
    authorAddress: comment.author?.address,
    shortAuthorAddress: comment.author?.address,
  }),
  useCommunity: () => undefined,
}));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/lib/localforage-lru/index.js', () => ({
  default: { createInstance: () => ({ getItem: vi.fn(), setItem: vi.fn() }) },
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
vi.mock('react-router-dom', () => ({
  Link: ({ children, to }: { children?: React.ReactNode; to: string }) => createElement('a', { href: to }, children),
}));
vi.mock('../../hooks/use-comment-media-info', () => ({ useCommentMediaInfo: () => undefined }));
vi.mock('../../hooks/use-community-display-name', () => ({
  useCommunityLink: (address?: string) => ({ name: address ?? '', path: address ? `/s/${address}` : '' }),
}));
vi.mock('../../hooks/use-post-obscuring', () => ({ default: () => ({}) }));
vi.mock('../../hooks/use-prefetch-intent', () => ({ default: () => ({}) }));
vi.mock('../../hooks/use-start-crosspost', () => ({ default: () => testState.startCrosspost }));
vi.mock('../modern-actions', () => ({ ModernFailedPublishNotice: () => null, ModernShareButton: () => null, ModernVoteButtons: () => null }));
vi.mock('../modern-comment-menu', () => ({
  default: ({ hasHideButton }: { hasHideButton?: boolean }) => createElement('button', { 'data-part': 'menu', 'data-hide-in-menu': String(!hasHideButton) }),
}));
vi.mock('../modern-community-about', () => ({ ModernJoinButton: () => createElement('button', { 'data-part': 'join' }) }));
vi.mock('../modern-community-avatar', () => ({ default: () => null }));
vi.mock('../modern-author-avatar', () => ({ default: () => null }));
vi.mock('../modern-layout', () => ({ modernStyles: {} }));

const gallery = [
  { url: 'https://example.com/one.png', htmlTagName: 'img', width: 400, height: 200, alt: 'First picture' },
  { url: 'https://example.com/two.mp4', htmlTagName: 'video' },
  { url: 'https://example.com/three.mp3', htmlTagName: 'audio' },
];

let container: HTMLDivElement;
let root: Root;

const render = (props: Record<string, unknown>) => act(async () => root.render(createElement(PostGallery, { onReveal: vi.fn(), ...props } as any)));
const mediaSources = () =>
  Array.from(container.querySelectorAll('img, video, audio')).map((element) => `${element.tagName.toLowerCase()} ${element.getAttribute('src')}`);

describe('PostGallery', () => {
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('shows every gallery item in order, in a labelled row that scrolls from the keyboard', async () => {
    await render({ gallery });

    expect(mediaSources()).toEqual(['img https://example.com/one.png', 'video https://example.com/two.mp4', 'audio https://example.com/three.mp3']);
    expect(container.querySelector('img')?.getAttribute('alt')).toBe('First picture');
    const row = container.querySelector('[role="group"]');
    expect(row?.getAttribute('aria-label')).toBe('media');
    expect(row?.getAttribute('tabindex')).toBe('0');
  });

  it('shows a single item, or a post page gallery, without the row', async () => {
    await render({ gallery: gallery.slice(0, 1) });
    expect(mediaSources()).toHaveLength(1);
    expect(container.querySelector('[role="group"]')).toBeNull();

    await render({ gallery, stacked: true });
    expect(mediaSources()).toHaveLength(3);
    expect(container.querySelector('[role="group"]')).toBeNull();
  });

  it('covers each item until revealed', async () => {
    const onReveal = vi.fn();
    await render({ gallery, obscuredLabel: 'view_spoiler', onReveal });

    const revealButtons = Array.from(container.querySelectorAll('button'));
    expect(revealButtons.map((button) => button.textContent)).toEqual(['view_spoiler', 'view_spoiler', 'view_spoiler']);
    await act(async () => revealButtons[0].click());
    expect(onReveal).toHaveBeenCalledOnce();
  });

  it('replaces covered audio with a button that reveals it', async () => {
    const onReveal = vi.fn();
    await render({ gallery: [gallery[2]], obscuredLabel: 'view_spoiler', onReveal });
    expect(container.querySelector('audio')).toBeNull();

    await act(async () => container.querySelector('button')!.click());
    expect(onReveal).toHaveBeenCalledOnce();
  });

  it('falls back to a link to the file when audio fails to load', async () => {
    await render({ gallery: [gallery[2]] });
    await act(async () => {
      container.querySelector('audio')!.dispatchEvent(new Event('error'));
    });

    expect(container.querySelector('audio')).toBeNull();
    expect(container.querySelector('a')?.getAttribute('href')).toBe(gallery[2].url);
  });

  it('falls back to a link to the file when an item fails to load', async () => {
    await render({ gallery: [gallery[0]] });
    await act(async () => {
      container.querySelector('img')!.dispatchEvent(new Event('error'));
    });
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('a')?.getAttribute('href')).toBe('https://example.com/one.png');
  });

  it('renders nothing for a comment without a gallery', async () => {
    await render({ gallery: undefined });
    expect(container.innerHTML).toBe('');
  });
});

describe('PostMedia', () => {
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  const renderLink = (link: string) => act(async () => root.render(createElement(PostMedia, { mediaInfo: { url: link, type: 'iframe' }, link, onReveal: vi.fn() })));

  it('drops failed webpage thumbnails and keeps the original link usable', async () => {
    const link = 'https://example.com/news';
    const mediaInfo = { url: link, type: 'webpage', thumbnail: link + '.jpg' };
    await act(async () => root.render(createElement(PostMedia, { mediaInfo, link, onReveal: vi.fn() })));
    await act(async () => {
      container.querySelector('img')!.dispatchEvent(new Event('error'));
    });
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('a')?.href).toBe(link);
  });

  it('plays a YouTube link in place, as Reddit does', async () => {
    for (const [link, src] of [
      ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/embed/dQw4w9WgXcQ'],
      ['https://youtu.be/dQw4w9WgXcQ', 'https://www.youtube.com/embed/dQw4w9WgXcQ'],
      ['https://www.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube.com/embed/dQw4w9WgXcQ'],
      ['https://m.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/embed/dQw4w9WgXcQ'],
      ['https://yewtu.be/dQw4w9WgXcQ', 'https://www.youtube.com/embed/dQw4w9WgXcQ'],
      ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=754', 'https://www.youtube.com/embed/dQw4w9WgXcQ?start=754'],
      ['https://youtu.be/dQw4w9WgXcQ?t=1h2m3s', 'https://www.youtube.com/embed/dQw4w9WgXcQ?start=3723'],
      ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90s', 'https://www.youtube.com/embed/dQw4w9WgXcQ?start=90'],
      ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1%26autoplay%3D1', 'https://www.youtube.com/embed/dQw4w9WgXcQ'],
      ['https://www.youtube.com/playlist?list=PL590L5WQmH8fJ54F369BLDSqIwcs-TCfs', 'https://www.youtube.com/embed/videoseries?list=PL590L5WQmH8fJ54F369BLDSqIwcs-TCfs'],
    ]) {
      await renderLink(link);
      expect(container.querySelector('iframe')?.getAttribute('src')).toBe(src);
      expect(container.querySelector('a')).toBeNull();
    }
  });

  it('keeps a link preview for YouTube links that name no video, and for other embeddable sites', async () => {
    for (const link of [
      'https://www.youtube.com/@channel',
      'https://m.youtube.com/@channel',
      'https://m.youtube.com/channel/UC123456789',
      'https://yewtu.be/channel/UC123456789',
      'https://yewtu.be/trending',
      'https://yewtu.be/search?q=foo',
      'https://x.com/user/status/1',
    ]) {
      await renderLink(link);
      expect(container.querySelector('iframe')).toBeNull();
      expect(container.querySelector('a')?.getAttribute('href')).toBe(link);
    }
  });

  it('does not embed a link whose video or playlist ID carries extra player parameters', async () => {
    for (const link of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ%3Fautoplay%3D1%26mute%3D1', 'https://www.youtube.com/playlist?list=PL590L5WQmH8%26autoplay%3D1']) {
      await renderLink(link);
      expect(container.querySelector('iframe')).toBeNull();
      expect(container.querySelector('a')?.getAttribute('href')).toBe(link);
    }
  });
});

describe('PostHeader', () => {
  const post = { cid: 'p', communityAddress: 'example.bso', author: { address: 'author.bso' }, link: 'https://example.com/story', timestamp: 1 };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  const render = (props: Record<string, unknown>) =>
    act(async () => root.render(createElement(PostHeader, { post, showCommunity: true, onHide: vi.fn(), ...props } as any)));
  const links = () => Array.from(container.querySelectorAll('a')).map((link) => link.getAttribute('href'));
  const parts = () => Array.from(container.querySelectorAll('[data-part]')).map((element) => element.getAttribute('data-part'));

  const hideButton = () => container.querySelector<HTMLButtonElement>('button[aria-label="hide"]');
  const hideInMenu = () => container.querySelector('[data-part="menu"]')?.getAttribute('data-hide-in-menu');

  it('accepts a post flair list without the legacy field and keeps other tags visible', async () => {
    await act(async () => root.render(createElement(PostTags, { post: { ...post, flairs: [{ text: 'News' }, { text: 'Science' }], spoiler: true }, nsfw: true })));
    const more = container.querySelector('button[popovertarget]');
    expect(more?.textContent).toBe('+1');
    expect(container.textContent).toContain('spoiler');
    expect(container.textContent).toContain('nsfw');
    const popup = document.getElementById(more!.getAttribute('popovertarget')!);
    expect(Array.from(popup!.querySelectorAll('[role="listitem"]'), (el) => el.textContent)).toEqual(['News', 'Science']);
  });

  it('toggles the full UTC date on a feed card and resets when reused for another post', async () => {
    await render({ inFeed: true });
    const time = container.querySelector('button time')!;
    expect(time?.getAttribute('datetime')).toBe('1970-01-01T00:00:01.000Z');
    expect(time.textContent).not.toContain('UTC');
    await act(async () => time.parentElement!.click());
    expect(time.textContent).toContain('00:00:01 UTC');
    await render({ inFeed: true, post: { ...post, timestamp: 2 } });
    expect(container.querySelector('button time')?.textContent).not.toContain('UTC');
    await render({ inFeed: true, post: { ...post, timestamp: undefined } });
    expect(container.querySelector('button time')).toBeNull();
  });

  it.each(['pending', 'failed'])('explains a %s edit on the post page', async (editState) => {
    await render({ editState, showEdited: true });
    expect(container.querySelector(`[title="${editState}_edit_info"]`)?.textContent).toBe(`${editState}_edit`);
  });

  it('shows a mixed feed the community and time only, with join, options and an x that hides', async () => {
    await render({ inFeed: true });
    expect(links()).toEqual(['/s/example.bso']);
    expect(parts()).toEqual(['join', 'menu']);
    expect(hideButton()).not.toBeNull();
    expect(hideInMenu()).toBe('false');
  });

  it("shows a community's feed the author, with hide in the options menu", async () => {
    await render({ inFeed: true, showCommunity: false });
    expect(links()).toEqual(['/u/author.bso']);
    expect(parts()).toEqual(['menu']);
    expect(hideButton()).toBeNull();
    expect(hideInMenu()).toBe('true');
  });

  it('keeps author flairs beside an author, separate from the post title and hidden in a mixed feed', async () => {
    const flaired = { ...post, author: { ...post.author, flairs: [{ text: 'artist' }, { text: 'expired', expiresAt: 1 }] } };
    await render({ post: flaired });
    expect(container.textContent).toContain('artist');
    expect(container.textContent).not.toContain('expired');
    await render({ post: flaired, inFeed: true, showCommunity: false });
    expect(container.textContent).toContain('artist');
    await render({ post: flaired, inFeed: true });
    expect(container.textContent).not.toContain('artist');
  });

  it('shows a post page the community over the author, without a domain, join or x', async () => {
    await render({ onHide: undefined });
    // the community's avatar and name both lead to it
    expect(links()).toEqual(['/s/example.bso', '/s/example.bso', '/u/author.bso']);
    expect(parts()).toEqual(['menu']);
    expect(hideButton()).toBeNull();
    expect(hideInMenu()).toBe('true');
  });

  it('hides the post, once it is published', async () => {
    const onHide = vi.fn();
    await render({ inFeed: true, onHide });
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="hide"]')!.click());
    expect(onHide).toHaveBeenCalledTimes(1);

    await render({ inFeed: true, post: { ...post, cid: undefined } });
    expect(hideButton()!.disabled).toBe(true);
  });
});

describe('PostActions', () => {
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  const crosspostButton = () => container.querySelector<HTMLButtonElement>('button[aria-label="crosspost"]')!;

  it('crossposts a post from its own button, disabled while the post cannot be crossposted', async () => {
    testState.startCrosspost = vi.fn();
    await act(async () => root.render(createElement(PostActions, { post: { cid: 'p', communityAddress: 'example.bso' } } as any)));
    await act(async () => crosspostButton().click());
    expect(testState.startCrosspost).toHaveBeenCalledTimes(1);

    testState.startCrosspost = undefined;
    await act(async () => root.render(createElement(PostActions, { post: { communityAddress: 'example.bso' } } as any)));
    expect(crosspostButton().disabled).toBe(true);
  });
});
