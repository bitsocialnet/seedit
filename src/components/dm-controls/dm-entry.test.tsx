// @vitest-environment jsdom

import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beginDirectMessage, isDmPeerHidden, watchDmOwner } from '../../lib/dm-navigation';
import DmEntry from './dm-entry';

vi.mock('../../lib/dm-navigation', () => ({ beginDirectMessage: vi.fn(), isDmPeerHidden: vi.fn(), watchDmOwner: vi.fn(() => () => true) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const address = '12D3KooWCm8hzun1TM8VqVowUqkE8CYsYAE6LzMCoXRsq8ZaYUEu';
const signature = { type: 'ed25519', publicKey: 'K78ZChw9hQ839Qj5DcmWUP/OSd+oFi/XIQHEjCmv8Zo', signature: 'A'.repeat(86) };
const post = { cid: 'post', author: { address, publicKey: address }, raw: { comment: { signature } } };
const profile = {
  address,
  profileResolution: { address, state: 'succeeded', error: undefined },
  profileStatus: 'found',
  isOtherAuthor: true,
  blocked: false,
} as const;
const button = (start: () => void) => (
  <button type='button' onClick={start}>
    Message
  </button>
);

describe('Direct message entry', () => {
  let container: HTMLDivElement;
  let root: Root;
  const render = (element: ReactElement) => act(async () => root.render(<MemoryRouter>{element}</MemoryRouter>));

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isDmPeerHidden).mockReturnValue(false);
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('passes only the original signer key to the inbox on activation from a post or its profile', async () => {
    for (const entry of [
      <DmEntry key='post' post={post}>
        {button}
      </DmEntry>,
      <DmEntry key='profile' profile={profile}>
        {button}
      </DmEntry>,
    ]) {
      await render(entry);
      expect(beginDirectMessage).not.toHaveBeenCalled();
      expect(container.querySelector('a')).toBeNull();
      await act(async () => container.querySelector('button')!.click());
      expect(beginDirectMessage).toHaveBeenCalledWith(address, expect.any(Function));
      vi.mocked(beginDirectMessage).mockClear();
    }
  });

  it('honors the active account and its block list for both entry points', async () => {
    vi.mocked(isDmPeerHidden).mockReturnValue(true);
    await render(<DmEntry post={post}>{button}</DmEntry>);
    expect(container.querySelector('button')).toBeNull();
    await render(<DmEntry profile={profile}>{button}</DmEntry>);
    expect(container.querySelector('button')).toBeNull();
    expect(isDmPeerHidden).toHaveBeenCalledWith(address);
  });

  it('updates an already visible post when an account becomes eligible or blocks the author', async () => {
    vi.mocked(isDmPeerHidden).mockReturnValue(true);
    await render(<DmEntry post={post}>{button}</DmEntry>);
    const [notify] = vi.mocked(watchDmOwner).mock.calls[0];
    expect(container.querySelector('button')).toBeNull();
    vi.mocked(isDmPeerHidden).mockReturnValue(false);
    await act(async () => notify());
    expect(container.querySelector('button')).not.toBeNull();
    vi.mocked(isDmPeerHidden).mockReturnValue(true);
    await act(async () => notify());
    expect(container.querySelector('button')).toBeNull();
  });

  it.each([
    { cid: undefined },
    { parentCid: 'parent' },
    { pendingApproval: true },
    { removed: true },
    { edit: { deleted: true } },
    { pseudonymityMode: 'per-post' },
    { raw: { comment: { signature, pseudonymityMode: 'per-author' } } },
    { raw: { comment: { signature }, commentUpdate: { cid: post.cid, removed: true } } },
    { raw: { comment: { signature }, commentUpdate: { cid: 'other-post' } } },
    { author: { address: 'alice.bso', publicKey: address } },
    { author: { address, publicKey: 'someone-else' } },
    { raw: { comment: { signature, author: { name: 'alias.bso' } } } },
    { signature: { ...signature, publicKey: 'different-key' } },
    { raw: { comment: { signature: { ...signature, signature: undefined } } } },
    { raw: { comment: { signature: { ...signature, publicKey: 'bad' } } } },
    { raw: undefined, signature },
  ])('does not use an unpublished, unsigned, hidden or ambiguous post (%#)', async (change) => {
    await render(<DmEntry post={{ ...post, ...change }}>{button}</DmEntry>);
    expect(container.querySelector('button')).toBeNull();
    expect(isDmPeerHidden).not.toHaveBeenCalled();
    expect(watchDmOwner).not.toHaveBeenCalled();
  });

  it.each([
    { address: 'alias.bso' },
    { blocked: true },
    { isOtherAuthor: false },
    { profileStatus: 'missing' as const },
    { profileResolution: { ...profile.profileResolution, address: 'someone-else' } },
    { profileResolution: { ...profile.profileResolution, state: 'loading' } },
  ])('does not offer messaging on an unverified, blocked or own profile (%#)', async (change) => {
    await render(<DmEntry profile={{ ...profile, ...change }}>{button}</DmEntry>);
    expect(container.querySelector('button')).toBeNull();
  });
});
