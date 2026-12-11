// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PostGallery, PostMedia } from './modern-post-card';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

// The card's hooks and actions are not under test; the gallery only needs the media helpers.
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({}));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/lib/localforage-lru/index.js', () => ({
  default: { createInstance: () => ({ getItem: vi.fn(), setItem: vi.fn() }) },
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router-dom', () => ({ Link: () => null }));
vi.mock('../../hooks/use-comment-media-info', () => ({ useCommentMediaInfo: () => undefined }));
vi.mock('../../hooks/use-community-display-name', () => ({ useCommunityName: () => () => '' }));
vi.mock('../../hooks/use-post-obscuring', () => ({ default: () => ({}) }));
vi.mock('../../hooks/use-prefetch-intent', () => ({ default: () => ({}) }));
vi.mock('../modern-actions', () => ({ ModernFailedPublishNotice: () => null, ModernShareButton: () => null, ModernVoteButtons: () => null }));
vi.mock('../modern-comment-menu', () => ({ default: () => null }));
vi.mock('../modern-community-avatar', () => ({ default: () => null }));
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
