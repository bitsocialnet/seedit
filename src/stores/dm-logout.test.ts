// @vitest-environment jsdom
import accountsStore from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js';
import { afterEach, expect, it, vi } from 'vitest';
import { dmGenerationKey, dmMarker } from '../lib/dm-storage-keys';
import { syncDms, watchDmRuntime } from './dm-runtime';
import useDmStore from './use-dm-store';

const load = vi.hoisted(() => vi.fn());
vi.mock('../lib/dm-sdk', () => ({ loadDmSdk: load }));
vi.mock('../constants/native-dms', () => ({ NATIVE_DMS_ENABLED: true, DM_MAILBOX_ORIGINS: ['https://mail.example'] }));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-database.js', () => ({
  default: { accountsMetadataDatabase: { getItem: async () => 'alice' } },
}));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js', async () => {
  const { createStore } = await import('zustand/vanilla');
  return { default: createStore(() => ({ activeAccountId: undefined, accounts: {} })) };
});

afterEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
});

// leaveAccount clears credentials first. Persisting the fallback selection
// can still be in progress or fail, leaving the same public key selected.
it('ends an imported session as soon as its credentials disappear, even before selecting a guest', async () => {
  const author = '12D3KooW' + 'A'.repeat(44);
  const alice = { id: 'alice', pkc: {}, signer: { address: author, type: 'ed25519', privateKey: 'fixture' } };
  accountsStore.setState({ activeAccountId: alice.id, accounts: { alice: { ...alice, forgeHosting: { imported: true } } } });
  localStorage.setItem(dmGenerationKey(alice), 'setup/installed');
  localStorage.setItem(dmMarker(alice), 'grant');
  const snapshot = {
    route: { author, origin: 'https://mail.example', enabled: true, signature: 'grant', expires: Math.floor(Date.now() / 1000) + 60 },
    contacts: [],
    history: [],
    outbox: [],
    rejected: [],
  };
  const box = { status: vi.fn(async () => snapshot), pull: vi.fn(async () => snapshot), flush: vi.fn() };
  load.mockResolvedValue({ mailboxClient: () => box });
  const stop = watchDmRuntime();
  try {
    await vi.waitFor(() => expect(useDmStore.getState()).toMatchObject({ phase: 'active', syncing: false }));
    box.status.mockClear();
    accountsStore.setState({ accounts: { alice: { ...alice, forgeHosting: {} } } });
    await vi.waitFor(() => expect(useDmStore.getState().phase).not.toBe('loading'));
    await syncDms();
    expect(useDmStore.getState().phase).toBe('no-account');
    expect(useDmStore.getState().data).toBeUndefined();
    expect(localStorage.getItem(dmGenerationKey(alice))).not.toBe('setup/installed');
    expect(localStorage.getItem(dmMarker(alice))).toBe('grant');
    expect(box.status).not.toHaveBeenCalled();
  } finally {
    stop?.();
  }
});
