// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import ModernAuthorAvatar from '../components/modern-author-avatar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PUBLIC_KEY = 'K78ZChw9hQ839Qj5DcmWUP/OSd+oFi/XIQHEjCmv8Zo';
const SIGNER = '12D3KooWCm8hzun1TM8VqVowUqkE8CYsYAE6LzMCoXRsq8ZaYUEu';
const testState = vi.hoisted(() => ({
  community: undefined as Record<string, unknown> | undefined,
  readKeys: [] as string[],
}));

// Assert the cache-only contract here; browser verification also exercises the installed hook.
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useCommunity: (options?: { community: { publicKey: string }; onlyIfCached: boolean }) => {
    if (!options) return undefined;
    expect(options.onlyIfCached).toBe(true);
    testState.readKeys.push(options.community.publicKey);
    return options.community.publicKey === SIGNER ? testState.community : undefined;
  },
}));

let root: Root;
let container: HTMLDivElement;
const comment = (extra: Partial<Comment> = {}) => ({ author: { address: 'unverified.bso' }, signature: { type: 'ed25519', publicKey: PUBLIC_KEY }, ...extra }) as Comment;
const published = (suggested: Record<string, unknown>) => ({ updatedAt: 1, raw: { communityIpfs: { updatedAt: 1, suggested } } });
const render = (value = comment()) => act(async () => root.render(<ModernAuthorAvatar comment={value} />));

describe('BSIP-14 author avatar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.community = undefined;
    testState.readKeys = [];
    container = document.createElement('div');
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('renders a fallback from a cold cache and requests only cached data', async () => {
    await render();
    await render();
    expect(testState.readKeys).toContain(SIGNER);
    expect(testState.readKeys).not.toContain('unverified.bso');
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).not.toBe('');
  });

  it('shows only a loaded author profile image and recovers from broken or changed URLs', async () => {
    testState.community = published({ uiType: 'author', avatarUrl: 'https://example.com/avatar.png' });
    await render();
    const image = container.querySelector('img')!;
    expect(image.getAttribute('src')).toBe('https://example.com/avatar.png');
    expect(image.getAttribute('alt')).toBe('');
    expect(image.getAttribute('loading')).toBe('lazy');
    await act(async () => image.dispatchEvent(new Event('error')));
    expect(container.querySelector('img')).toBeNull();
    testState.community = published({ uiType: 'author', avatarUrl: 'https://example.com/new.png' });
    await render();
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://example.com/new.png');
    testState.community = published({ avatarUrl: 'https://example.com/not-a-profile.png' });
    await render();
    expect(container.querySelector('img')).toBeNull();
  });

  it('does not attribute an alias profile to a pseudonymous author or probe a pending author', async () => {
    testState.community = published({ uiType: 'author', avatarUrl: 'https://example.com/alias.png' });
    await render(comment({ pseudonymityMode: 'per-post' }));
    expect(testState.readKeys).not.toContain(SIGNER);
    expect(container.querySelector('img')).toBeNull();
    await render(comment({ signature: undefined }));
    expect(container.querySelector('img')).toBeNull();
  });
  it('ignores malformed or unknown signature keys instead of attributing a profile to them', async () => {
    await render(comment({ signature: { type: 'ed25519', publicKey: 'invalid' } } as Partial<Comment>));
    await render(comment({ signature: { type: 'unknown', publicKey: PUBLIC_KEY } } as Partial<Comment>));
    expect(testState.readKeys).toEqual([]);
    expect(container.querySelector('img')).toBeNull();
  });
  it('ignores optimistic promotion of a board and optimistic replacement of a profile picture', async () => {
    testState.community = { ...published({ uiType: 'community' }), suggested: { uiType: 'author', avatarUrl: 'https://example.com/optimistic.png' } };
    await render();
    expect(container.querySelector('img')).toBeNull();
    testState.community = {
      ...published({ uiType: 'author', avatarUrl: 'https://example.com/published.png' }),
      suggested: { uiType: 'author', avatarUrl: 'https://example.com/optimistic.png' },
    };
    await render();
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://example.com/published.png');
    testState.community = { updatedAt: 1, suggested: { uiType: 'author', avatarUrl: 'https://example.com/no-record.png' } };
    await render();
    expect(container.querySelector('img')).toBeNull();
  });
});
