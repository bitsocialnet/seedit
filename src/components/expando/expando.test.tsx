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
  default: () => ({ blurNsfwThumbnails: true, setBlurNsfwThumbnails: vi.fn(), autoplayVideosOnComments: false, muteVideosOnComments: false }),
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

  it('shows no gallery on a removed comment', async () => {
    await render({ galleryMediaInfos, removed: true, content: '[removed]' });
    expect(mediaSources()).toEqual([]);
  });
});
