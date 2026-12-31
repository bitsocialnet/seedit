// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Expando from './expando';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router-dom', () => ({
  Link: ({ children, to, onClick }: { children: React.ReactNode; to: string; onClick?: React.MouseEventHandler }) => createElement('a', { href: to, onClick }, children),
  useParams: () => ({}),
}));
vi.mock('../../stores/use-content-options-store', () => ({
  default: () => ({ blurNsfwThumbnails: true, setBlurNsfwThumbnails: vi.fn(), autoplayVideosOnComments: true, muteVideosOnComments: false }),
}));
vi.mock('../../hooks/use-is-nsfw-community', () => ({ useIsNsfwCommunity: () => false }));
vi.mock('../markdown', () => ({ default: () => null }));
vi.mock('../embed', () => ({ default: () => null }));

const link = 'https://example.com/link.png';
const galleryMediaInfos = [
  { url: 'https://example.com/one.png', type: 'image', alt: 'First picture' },
  { url: 'https://example.com/two.mp4', type: 'video' },
  { url: 'https://example.com/three.mp3', type: 'audio' },
];

let container: HTMLDivElement;
let root: Root;

const render = (props: Record<string, unknown>) => act(async () => root.render(createElement(Expando, { expanded: true, showContent: true, ...props } as any)));
const mediaSources = () =>
  Array.from(container.querySelectorAll('img, video, audio')).map((element) => `${element.tagName.toLowerCase()} ${element.getAttribute('src')}`);

describe('Expando gallery', () => {
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows the link's media first, then each gallery item", async () => {
    await render({ link, commentMediaInfo: { url: link, type: 'image' }, galleryMediaInfos });

    expect(mediaSources()).toEqual([
      `img ${link}`,
      'img https://example.com/one.png',
      'video https://example.com/two.mp4#t=0.001',
      'audio https://example.com/three.mp3',
    ]);
    expect(container.querySelectorAll('img')[1].getAttribute('alt')).toBe('First picture');
  });

  it('shows the gallery of a comment without a link, and collapses from a click on an item', async () => {
    const toggleExpanded = vi.fn();
    await render({ galleryMediaInfos, toggleExpanded });

    expect(mediaSources()).toHaveLength(3);
    await act(async () => container.querySelector('img')!.click());
    expect(toggleExpanded).toHaveBeenCalledOnce();
  });

  it('covers every gallery item of a spoiler until one is clicked', async () => {
    await render({ galleryMediaInfos, spoiler: true });
    expect(container.textContent).toBe('view_spoiler'.repeat(3));

    await act(async () => (container.firstElementChild!.firstElementChild as HTMLElement).click());
    expect(container.textContent).toBe('');
  });

  it('loads no gallery picture while collapsed, and starts only the first video when open', async () => {
    const galleryMediaInfos = [
      { url: 'https://example.com/one.png', type: 'image' },
      { url: 'https://example.com/two.mp4', type: 'video' },
      { url: 'https://example.com/three.mp4', type: 'video' },
    ];
    await render({ expanded: false, galleryMediaInfos });
    expect(container.querySelector('img')).toBeNull();

    await render({ expanded: true, galleryMediaInfos });
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://example.com/one.png');
    expect(Array.from(container.querySelectorAll('video')).map((video) => video.autoplay)).toEqual([true, false]);
  });

  it.each([
    ['picture', 'image', 'img'],
    ['video', 'video', 'video'],
    ['audio', 'audio', 'audio'],
  ])('replaces a gallery %s that fails to load with a link to its file', async (_name, type, tagName) => {
    const url = `https://example.com/broken.${type}`;
    await render({ galleryMediaInfos: [{ url, type }], toggleExpanded: vi.fn() });
    await act(async () => {
      container.querySelector(tagName)!.dispatchEvent(new Event('error'));
    });

    expect(container.querySelector(tagName)).toBeNull();
    const fileLink = container.querySelector('a')!;
    expect(fileLink.getAttribute('href')).toBe(url);
    expect(fileLink.getAttribute('target')).toBe('_blank');
  });

  it('keeps a playable video when the same file fails as a picture', async () => {
    const url = 'https://example.com/clip.mp4';
    await render({
      galleryMediaInfos: [
        { url, type: 'image' },
        { url, type: 'video' },
      ],
    });
    await act(async () => {
      container.querySelector('img')!.dispatchEvent(new Event('error'));
    });

    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('video')).not.toBeNull();
  });

  it('shows no gallery on a removed comment', async () => {
    await render({ galleryMediaInfos, removed: true, content: '[removed]' });
    expect(mediaSources()).toEqual([]);
  });

  it('falls back to the link for a missing primary image, then shows a different photo', async () => {
    await render({ link, commentMediaInfo: { url: link, type: 'image' } });
    await act(async () => {
      container.querySelector('img')!.dispatchEvent(new Event('error'));
    });
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('a')?.textContent).toBe(link);
    const next = link + '?v=2';
    await render({ link: next, commentMediaInfo: { url: next, type: 'image' } });
    expect(container.querySelector('img')?.src).toBe(next);
  });

  it('limits tall media by its reported proportions and leaves unknown dimensions to CSS', async () => {
    await render({ link, commentMediaInfo: { url: link, type: 'image', width: 300, height: 900 } });
    const image = container.querySelector('img')!;
    expect(image.style.maxWidth).toContain('300px');
    expect(image.style.maxWidth).toContain('vh');
    expect(image.style.aspectRatio).toContain('300 / 900');
    await render({ link, commentMediaInfo: { url: link, type: 'image' } });
    expect(image.style.maxWidth).toBe('');
  });
});
