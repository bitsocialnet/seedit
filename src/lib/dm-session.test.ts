// @vitest-environment jsdom
import accountsStore from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/index.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dmGenerationKey, dmMarker } from './dm-storage-keys';
import { watchDmLogout } from './dm-session';
import { retiredKey } from './utils/community-preferences';

vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/index.js', async () => {
  const { createStore } = await import('zustand/vanilla');
  return { default: createStore(() => ({ activeAccountId: undefined, accounts: {} })) };
});

const alice = { id: 'alice', signer: { address: 'original' }, forgeHosting: { imported: true } };
const generation = dmGenerationKey(alice);
const marker = dmMarker(alice);
let stop: () => void;

describe('account changes in a build with messaging turned off', () => {
  beforeEach(() => {
    accountsStore.setState({ activeAccountId: alice.id, accounts: { alice } });
    stop = watchDmLogout();
  });
  afterEach(() => {
    stop();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('creates no messaging records for someone who has never enrolled', () => {
    accountsStore.setState({ activeAccountId: 'bob' });
    expect(localStorage.length).toBe(0);
  });

  it('suspends just the previous owner after an account switch, even during enrollment', () => {
    localStorage.setItem(generation, 'setup/pending');
    const other = dmGenerationKey({ id: 'bob' });
    localStorage.setItem(other, 'unchanged');
    accountsStore.setState({ accounts: { alice: { ...alice, name: 'new name' } } });
    expect(localStorage.getItem(generation)).toBe('setup/pending');
    accountsStore.setState({ activeAccountId: 'bob' });
    expect(localStorage.getItem(generation)).not.toBe('setup/pending');
    expect(localStorage.getItem(other)).toBe('unchanged');
  });

  it('invalidates an imported login without deleting the device marker', () => {
    localStorage.setItem(marker, 'older-installation');
    accountsStore.setState({ accounts: { alice: { ...alice, forgeHosting: {} } } });
    expect(localStorage.getItem(generation)).toBeTruthy();
    expect(localStorage.getItem(marker)).toBe('older-installation');
  });

  it('does not leave a resumable session if a switch overlaps an unsuccessful deletion', () => {
    localStorage.setItem(generation, 'setup/installed');
    localStorage.setItem(marker, 'installed');
    localStorage.setItem(retiredKey(alice.id), 'pending');
    accountsStore.setState({ activeAccountId: 'bob' });
    localStorage.removeItem(retiredKey(alice.id));
    expect(localStorage.getItem(generation)).toBeNull();
    expect(localStorage.getItem(marker)).toBe('installed');
  });

  it('removes the old generation on a failed logout write and never recreates one for a retired account', () => {
    localStorage.setItem(generation, 'existing');
    localStorage.setItem(marker, 'installed');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('storage full', 'QuotaExceededError');
    });
    accountsStore.setState({ accounts: { alice: { ...alice, signer: { address: 'changed' } } } });
    expect(localStorage.getItem(generation)).toBeNull();
    expect(localStorage.getItem(marker)).toBe('installed');
    localStorage.setItem(retiredKey(alice.id), 'pending');
    accountsStore.setState({ activeAccountId: 'bob' });
    expect(localStorage.getItem(generation)).toBeNull();
  });
});
