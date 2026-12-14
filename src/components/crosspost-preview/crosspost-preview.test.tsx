// @vitest-environment jsdom

import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CrosspostPreview from './crosspost-preview';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const baseSource = {
  author: { address: 'source-author.bso', displayName: 'Source author', nameResolved: false },
  cid: 'source-cid',
  communityAddress: 'source-community.bso',
  content: 'A compact source excerpt',
  downvoteCount: 2,
  isCommunityVerified: false,
  replyCount: 4,
  signature: { publicKey: 'source-public-key' },
  state: 'succeeded',
  timestamp: Math.floor(Date.now() / 1000) - 3600,
  title: 'Source post',
  upvoteCount: 9,
};

const testState = vi.hoisted(() => ({
  source: {} as Record<string, any>,
}));

vi.mock('../modern-layout', () => ({ modernStyles: {} }));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useCrosspost: () => testState.source,
  useCommunity: (opts?: { community: { publicKey: string } }) =>
    opts ? { raw: { communityIpfs: { suggested: { uiType: 'author' }, anchor: { publicKey: opts.community.publicKey } } } } : undefined,
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ i18n: { language: 'en' }, t: (key: string) => key }),
}));

vi.mock('react-router-dom', () => ({
  Link: ({ children, ...props }: { children?: React.ReactNode; to: string }) => createElement('a', { ...props, href: props.to }, children),
  useParams: () => ({}),
}));

vi.mock('../../lib/utils/media-utils', () => ({
  getCommentMediaInfo: ({ link }: { link?: string }) => {
    if (!link) return undefined;
    if (link.endsWith('.jpg')) return { type: 'image', url: link };
    if (link.includes('youtube.com')) return { type: 'iframe', url: link };
    return { type: 'webpage', url: link };
  },
}));

vi.mock('../../hooks/use-is-nsfw-community', () => ({
  useIsNsfwCommunity: () => false,
}));

vi.mock('../embed', () => ({
  default: ({ url }: { url: string }) => createElement('div', { 'data-testid': 'embed', 'data-url': url }),
}));

let container: HTMLDivElement;
let root: Root;

describe('CrosspostPreview', () => {
  beforeEach(() => {
    testState.source = { ...baseSource, author: { ...baseSource.author }, signature: { ...baseSource.signature } };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const renderPreview = async (props: { modern?: boolean; revealed?: boolean } = {}) => {
    await act(async () => {
      root.render(createElement(CrosspostPreview, { crosspost: { cid: 'source-cid', comment: {} }, ...props }));
    });
    // Markdown loads lazily; let its module resolve so React retries the suspended selftext.
    await act(async () => {
      await import('../markdown/markdown');
    });
  };

  it('renders old Reddit metadata without an inner thumbnail or unverified community origin', async () => {
    await renderPreview();

    expect(container.textContent).toContain('Source post');
    expect(container.textContent).toContain('origin_unconfirmed');
    expect(container.textContent).not.toContain('7 points');
    expect(container.textContent).not.toContain('4 post_comments');
    expect(container.textContent).toContain('Source author');
    expect(container.textContent).not.toContain('source-community.bso');
    expect(container.textContent).toContain('•');
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('[aria-hidden="true"]')).toBeNull();
  });

  it.each([false, true])('keeps self-signed text and distinguishes unknown, removed and deleted origins (modern %s)', async (modern) => {
    const destination = '12D3KooWCm8hzun1TM8VqVowUqkE8CYsYAE6LzMCoXRsq8ZaYUEu';
    const comment = {
      signature: { type: 'ed25519', publicKey: 'K78ZChw9hQ839Qj5DcmWUP/OSd+oFi/XIQHEjCmv8Zo' },
      content: 'Signed text',
      communityPublicKey: 'claimed-origin',
    };
    const render = async (address: string) => {
      await act(async () => root.render(<CrosspostPreview modern={modern} destination={address} crosspost={{ cid: 'source-cid', comment }} />));
      await act(async () => {
        await import('../markdown/markdown');
      });
    };
    testState.source = { ...testState.source, content: undefined, removed: true };
    await render(destination);
    expect(container.textContent).toContain('profile_kept');
    expect(container.textContent).toContain('s/claimed-origin');
    expect(container.querySelector('a[href*="claimed-origin"]')).toBeNull();
    expect(container.textContent).toContain('Signed text');
    expect(container.textContent).not.toContain('removed');
    expect(container.textContent).not.toContain('source-community.bso');
    await render('another-key');
    expect(container.textContent).toContain('origin_unconfirmed');
    expect(container.textContent).not.toContain('profile_kept');
    testState.source = { ...testState.source, isCommunityVerified: true };
    await render(destination);
    expect(container.textContent).toContain('removed');
    expect(container.textContent).toContain('Signed text');
    expect(container.textContent).toContain('s/source-community.bso');
    testState.source = { ...testState.source, removed: false, raw: { commentUpdate: { edit: { deleted: true } } } };
    await render(destination);
    expect(container.textContent).toContain('deleted');
    expect(container.textContent).toContain('Signed text');
  });

  it('links to the verified source using its exact community address', async () => {
    testState.source = { ...testState.source, isCommunityVerified: true };
    await renderPreview();

    expect(container.textContent).toContain('7 points');
    expect(container.textContent).toContain('4 post_comments');
    const links = Array.from(container.querySelectorAll('a'));
    expect(container.textContent).toContain('s/source-community.bso');
    expect(links.some((link) => link.getAttribute('href')?.includes('source-community.bso') && link.getAttribute('href')?.includes('source-cid'))).toBe(true);
  });

  it('uses the derived author address instead of a signing public key', async () => {
    testState.source = {
      ...testState.source,
      author: { address: 'LeJuiWwdmhQE', nameResolved: false },
      signature: { publicKey: 'QcKWVClmXHCg' },
    };
    await renderPreview();

    expect(container.textContent).toContain('LeJuiWwdmhQE');
    expect(container.textContent).not.toContain('QcKWVClmXHCg');
  });

  it('renders selftext and direct image media inside the preview', async () => {
    testState.source = { ...testState.source, link: 'https://example.com/source.jpg' };
    await renderPreview();

    expect(container.querySelector('img[src="https://example.com/source.jpg"]')).not.toBeNull();
    expect(container.textContent).toContain('A compact source excerpt');
  });

  it('hides failed media while preserving the source selftext', async () => {
    testState.source = { ...testState.source, link: 'https://example.com/missing.jpg' };
    await renderPreview();

    const image = container.querySelector('img[src="https://example.com/missing.jpg"]') as HTMLImageElement;
    await act(async () => {
      image.dispatchEvent(new Event('error'));
    });

    expect(container.querySelector('img[src="https://example.com/missing.jpg"]')).toBeNull();
    expect(container.textContent).toContain('A compact source excerpt');
  });

  it('renders supported embeds inside the media treatment', async () => {
    testState.source = { ...testState.source, content: undefined, link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' };
    await renderPreview();

    expect(container.querySelector('[data-testid="embed"]')?.getAttribute('data-url')).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  });
  it('keeps a spoilered source media hidden in the old interface, with no cover', async () => {
    testState.source = { ...testState.source, link: 'https://example.com/source.jpg', spoiler: true };
    await renderPreview();

    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('A compact source excerpt');
    expect(container.querySelector('button')).toBeNull();
  });

  it('covers a spoilered source in the modern interface until it is revealed', async () => {
    testState.source = { ...testState.source, link: 'https://example.com/source.jpg', spoiler: true };
    await renderPreview({ modern: true });

    const covered = container.querySelector('[inert]');
    expect(covered?.querySelector('img[src="https://example.com/source.jpg"]')).toBeTruthy();
    expect(covered?.textContent).toContain('A compact source excerpt');
    const revealButton = container.querySelector('button');
    expect(revealButton?.textContent).toBe('view_spoiler');

    await act(async () => {
      revealButton?.click();
    });

    expect(container.querySelector('button')).toBeNull();
    expect(container.querySelector('[inert]')).toBeNull();
    expect(container.querySelector('img[src="https://example.com/source.jpg"]')).not.toBeNull();
  });

  it('keeps an untitled covered source excerpt out of its title until it is revealed', async () => {
    testState.source = { ...testState.source, title: undefined, spoiler: true, isCommunityVerified: true };
    await renderPreview({ modern: true });

    const header = container.querySelector('section > div');
    expect(header?.textContent).not.toContain('A compact source excerpt');
    expect(container.querySelector('a[aria-label="A compact source excerpt"]')).toBeNull();
    expect(container.querySelector('[inert]')?.textContent).toContain('A compact source excerpt');

    await act(async () => {
      container.querySelector('button')?.click();
    });

    expect(container.querySelector('a[aria-label="A compact source excerpt"]')).not.toBeNull();
  });

  it('shows a spoilered source uncovered once the post that shares it is revealed', async () => {
    testState.source = { ...testState.source, link: 'https://example.com/source.jpg', spoiler: true };
    await renderPreview({ modern: true, revealed: true });

    expect(container.querySelector('button')).toBeNull();
    expect(container.querySelector('[inert]')).toBeNull();
    expect(container.querySelector('img[src="https://example.com/source.jpg"]')).not.toBeNull();
  });

  it('shows an ordinary source in the modern interface without a cover', async () => {
    await renderPreview({ modern: true });

    expect(container.querySelector('button')).toBeNull();
    expect(container.querySelector('[inert]')).toBeNull();
    expect(container.textContent).toContain('A compact source excerpt');
  });
});
