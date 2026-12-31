// @vitest-environment jsdom

import '../test-utils/jsdom-storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StarterAccount } from './starter-account';
import { deleteAccountAfterStarterWrites, persistStarterAccountUpdate, resumeDmErasures } from './starter-account-persistence';
import { writePreference, preferenceKey } from './community-preferences';
import { savePreference, communityPreferences } from '../../stores/community-preferences';

const fake = vi.hoisted(() => {
  const state = { accounts: {} as Record<string, unknown>, accountNamesToAccountIds: {} as Record<string, string> };
  return {
    state,
    database: new Map<string, unknown>(),
    store: {
      getState: () => state,
      setState: (update: object | ((current: typeof state) => object)) => Object.assign(state, typeof update === 'function' ? update(state) : update),
    },
    addAccount: vi.fn(),
    readMetadata: vi.fn(),
    deleteAccount: vi.fn(),
  };
});

vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-database.js', () => ({
  default: { addAccount: fake.addAccount, accountsMetadataDatabase: { getItem: fake.readMetadata } },
}));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js', () => ({ default: fake.store }));
vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ deleteAccount: fake.deleteAccount }));

const account = { id: 'account-id', name: 'Account 1', subscriptions: [] } as unknown as StarterAccount;
const addStarterSubscription = (currentAccount: StarterAccount) => ({ ...currentAccount, subscriptions: ['starter.bso'] }) as StarterAccount;

const createDeferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
};

describe('deleteAccountAfterStarterWrites', () => {
  let deleteCanFinish: ReturnType<typeof createDeferred>;

  beforeEach(() => {
    localStorage.clear();
    communityPreferences.setState(new Map(), true);
    vi.clearAllMocks();
    fake.state.accounts = { [account.id]: account };
    fake.state.accountNamesToAccountIds = { [account.name]: account.id };
    fake.database.clear();
    fake.database.set(account.id, account);
    fake.readMetadata.mockReset().mockImplementation(async () => [...fake.database.keys()]);
    fake.addAccount.mockImplementation(async (nextAccount: StarterAccount) => {
      fake.database.set(nextAccount.id, nextAccount);
    });
    // Like the hooks' deleteAccount: the database row goes first, the store entry only after more awaited steps.
    deleteCanFinish = createDeferred();
    fake.deleteAccount.mockImplementation(async (accountName: string) => {
      const accountId = fake.state.accountNamesToAccountIds[accountName];
      fake.database.delete(accountId);
      await deleteCanFinish.promise;
      const accounts = { ...fake.state.accounts };
      delete accounts[accountId];
      fake.state.accounts = accounts;
    });
  });

  describe('private messages on explicit local erasure', () => {
    const author = '12D3KooW' + 'A'.repeat(44);
    const other = '12D3KooW' + 'B'.repeat(44);
    const marker = 'seedit.dm.v1/' + account.id;
    const session = 'seedit.dm.session/' + account.id;
    const cleanup = 'seedit.dm.erase/' + author;
    const lock = 'bitsocial-chat/m1/' + author;
    const vault = (aborts = 0) => {
      const slots = new Set([author, 'pending/' + author, other, 'pending/' + other]);
      const transaction = vi.fn(() => {
        const deleted: string[] = [];
        const tx = {
          objectStore: () => ({ delete: (key: string) => deleted.push(key) }),
          oncomplete: () => {},
          onabort: () => {},
          error: new DOMException('Write aborted', 'AbortError'),
        };
        queueMicrotask(() => {
          if (aborts-- > 0) return tx.onabort();
          for (const key of deleted) slots.delete(key);
          tx.oncomplete();
        });
        return tx;
      });
      const close = vi.fn();
      const open = vi.fn(() => {
        const request = { result: { transaction, close }, onsuccess: () => {} };
        queueMicrotask(() => request.onsuccess());
        return request;
      });
      vi.stubGlobal('indexedDB', { databases: async () => [{ name: 'bitsocial-chat-m1-v1' }], open });
      return { slots, transaction, close };
    };

    beforeEach(() => {
      fake.state.accounts[account.id] = { ...account, signer: { address: author } };
      deleteCanFinish.resolve();
    });
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('waits for the M1 writer and erases just this author’s active and pending keys, route, read receipts and session', async () => {
      const { slots, transaction, close } = vault();
      slots.delete('pending/' + author);
      const writer = createDeferred();
      const request = vi.fn(async (key: string, run: () => Promise<void>) => {
        if (key === lock) await writer.promise;
        await run();
      });
      vi.stubGlobal('navigator', { locks: { request } });
      for (const key of [marker, marker + '/one', marker + '/two', session, marker + '2/one', session + '2']) localStorage.setItem(key, 'saved');
      const deletion = deleteAccountAfterStarterWrites(account.name);
      await vi.waitFor(() => expect(request).toHaveBeenCalledWith(lock, expect.any(Function)));
      expect(transaction).not.toHaveBeenCalled();
      slots.add('pending/' + author);
      writer.resolve();
      await deletion;
      expect(transaction).toHaveBeenCalledExactlyOnceWith('devices', 'readwrite', { durability: 'strict' });
      expect(close).toHaveBeenCalledOnce();
      expect([...slots]).toEqual([other, 'pending/' + other]);
      for (const key of [marker, marker + '/one', marker + '/two', session]) expect(localStorage.getItem(key)).toBeNull();
      for (const key of [marker + '2/one', session + '2']) expect(localStorage.getItem(key)).toBe('saved');
    });

    it('does not open a database when no device was installed', async () => {
      const open = vi.fn();
      vi.stubGlobal('indexedDB', { databases: async () => [{ name: 'an-unrelated-store' }], open });
      await deleteAccountAfterStarterWrites(account.name);
      expect(open).not.toHaveBeenCalled();
      expect(fake.database.has(account.id)).toBe(false);
    });

    it('aborts creation of an absent vault when the browser cannot list databases', async () => {
      const request = { transaction: { abort: vi.fn() }, onupgradeneeded: vi.fn(), onerror: vi.fn() };
      vi.stubGlobal('indexedDB', {
        open: () => {
          queueMicrotask(() => {
            request.onupgradeneeded();
            request.onerror(new Event('error', { cancelable: true }));
          });
          return request;
        },
      });
      await deleteAccountAfterStarterWrites(account.name);
      expect(request.transaction.abort).toHaveBeenCalledOnce();
      expect(fake.database.has(account.id)).toBe(false);
    });

    it('preserves local history when a failed deletion leaves the account in memory and its metadata unreadable', async () => {
      const { slots } = vault();
      localStorage.setItem(marker, 'route');
      fake.deleteAccount.mockRejectedValueOnce(new Error('deletion interrupted'));
      fake.readMetadata.mockRejectedValueOnce(new Error('unavailable'));
      await expect(deleteAccountAfterStarterWrites(account.name)).rejects.toThrow('deletion interrupted');
      expect(slots.has(author)).toBe(true);
      expect(localStorage.getItem(marker)).toBe('route');
    });

    it('keeps the surviving device on an early failure but erases it on a failure after account removal', async () => {
      const { slots } = vault();
      localStorage.setItem(marker, 'route');
      fake.deleteAccount.mockRejectedValueOnce(new Error('before'));
      await expect(deleteAccountAfterStarterWrites(account.name)).rejects.toThrow('before');
      expect(slots.has(author)).toBe(true);
      expect(localStorage.getItem(marker)).toBe('route');
      fake.deleteAccount.mockImplementationOnce(async () => {
        fake.database.delete(account.id);
        throw new Error('after');
      });
      await expect(deleteAccountAfterStarterWrites(account.name)).rejects.toThrow('after');
      expect(slots.has(author)).toBe(false);
      expect(localStorage.getItem(marker)).toBeNull();
    });

    it('allows a retry when storage cannot be opened, without deleting the owning account first', async () => {
      vi.stubGlobal('indexedDB', {
        open: () => {
          throw new Error('access denied');
        },
      });
      await expect(deleteAccountAfterStarterWrites(account.name)).rejects.toThrow('access denied');
      expect(fake.database.has(account.id)).toBe(true);
      const { slots } = vault(1);
      await deleteAccountAfterStarterWrites(account.name);
      expect(slots.has(author)).toBe(false);
    });

    it('does not claim to erase an installed device if IndexedDB has become unavailable', async () => {
      localStorage.setItem(marker, 'route');
      vi.stubGlobal('indexedDB', undefined);
      await expect(deleteAccountAfterStarterWrites(account.name)).rejects.toThrow(/storage/i);
      expect(fake.database.has(account.id)).toBe(true);
      expect(localStorage.getItem(marker)).toBe('route');
    });

    it('keeps the account recoverable if IndexedDB disappears between enrollment and publication', async () => {
      localStorage.setItem(session, 'setup/pending');
      vi.stubGlobal('indexedDB', undefined);
      await expect(deleteAccountAfterStarterWrites(account.name)).rejects.toThrow(/storage/i);
      expect(fake.database.has(account.id)).toBe(true);
      expect(localStorage.getItem(session)).toBe('setup/pending');
    });

    it('removes read markers but still reports a persistent device cleanup failure', async () => {
      const { close } = vault(Infinity);
      localStorage.setItem(marker + '/read', '1');
      await expect(deleteAccountAfterStarterWrites(account.name)).rejects.toThrow(/private messages/i);
      expect(close).toHaveBeenCalledOnce();
      expect(localStorage.getItem(marker + '/read')).toBeNull();
      await resumeDmErasures();
      expect(localStorage.getItem(cleanup)).toBe(account.id);
      vi.stubGlobal('indexedDB', undefined);
      await resumeDmErasures();
      expect(localStorage.getItem(cleanup)).toBe(account.id);
    });

    it('can finish erasure after two aborted transactions and loss of the account and name mapping', async () => {
      const { slots } = vault(2);
      localStorage.setItem(marker, 'route');
      await expect(deleteAccountAfterStarterWrites(account.name)).rejects.toThrow(/private messages/i);
      fake.state.accountNamesToAccountIds = {};
      expect(fake.database.has(account.id)).toBe(false);
      expect(slots.has(author)).toBe(true);
      expect(localStorage.getItem(cleanup)).toBe(account.id);
      await resumeDmErasures();
      expect([...slots]).toEqual([other, 'pending/' + other]);
      expect(localStorage.getItem(cleanup)).toBeNull();
      expect(fake.deleteAccount).toHaveBeenCalledOnce();
    });

    it('records the public cleanup target before account removal and drops it when deletion fails early', async () => {
      const { slots } = vault();
      let intent: string | null = null;
      fake.deleteAccount.mockImplementationOnce(async () => {
        intent = localStorage.getItem(cleanup);
        throw new Error('early');
      });
      await expect(deleteAccountAfterStarterWrites(account.name)).rejects.toThrow('early');
      expect(intent).toBe(account.id);
      expect(localStorage.getItem(cleanup)).toBeNull();
      expect(slots.has(author)).toBe(true);
    });

    it('leaves deletion retryable if it cannot record the target before removing a device owner', async () => {
      const { slots } = vault();
      const write = Storage.prototype.setItem;
      const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
        if (key === cleanup) throw new DOMException('storage full', 'QuotaExceededError');
        write.call(this, key, value);
      });
      try {
        await expect(deleteAccountAfterStarterWrites(account.name)).rejects.toThrow();
        expect(fake.deleteAccount).not.toHaveBeenCalled();
        expect(slots.has(author)).toBe(true);
      } finally {
        blocked.mockRestore();
      }
    });

    it('never retries a stale erasure against a surviving account or assumes deletion while metadata is unreadable', async () => {
      const { slots, transaction } = vault();
      localStorage.setItem(cleanup, account.id);
      fake.readMetadata.mockRejectedValueOnce(new Error('unavailable'));
      await resumeDmErasures();
      expect(localStorage.getItem(cleanup)).toBe(account.id);
      await resumeDmErasures();
      expect(localStorage.getItem(cleanup)).toBeNull();
      expect(slots.has(author)).toBe(true);
      expect(transaction).not.toHaveBeenCalled();
    });

    it('releases the retirement marker left by a closed tab only if the account survived', async () => {
      const { slots } = vault();
      const retired = 'seedit:retired:' + account.id;
      localStorage.setItem(retired, 'interrupted');
      localStorage.setItem(cleanup, account.id);
      await resumeDmErasures();
      expect(localStorage.getItem(cleanup)).toBeNull();
      expect(localStorage.getItem(retired)).toBeNull();
      expect(slots.has(author)).toBe(true);
    });

    it('never waits for the retirement lock while holding a device lock needed by a live deletion', async () => {
      const { slots } = vault();
      const retired = 'seedit:retired:' + account.id;
      localStorage.setItem(retired, 'live');
      localStorage.setItem(cleanup, account.id);
      const request = vi.fn(async (key: string, run: () => Promise<void>, check: (lock: null) => Promise<boolean>) => {
        if (key === lock) return run();
        return check(null);
      });
      vi.stubGlobal('navigator', { locks: { request } });
      await resumeDmErasures();
      expect(request).toHaveBeenCalledWith(retired, { ifAvailable: true }, expect.any(Function));
      expect(localStorage.getItem(retired)).toBe('live');
      expect(localStorage.getItem(cleanup)).toBe(account.id);
      expect(slots.has(author)).toBe(true);
    });

    it('bounds startup without releasing another author’s pending erasure or cancelling the queued cleanup', async () => {
      const { slots } = vault();
      const writer = createDeferred();
      fake.database.clear();
      localStorage.setItem(cleanup, account.id);
      const request = vi.fn(async (_key: string, run: () => Promise<void>) => {
        await writer.promise;
        await run();
      });
      vi.stubGlobal('navigator', { locks: { request } });
      vi.useFakeTimers();
      try {
        const ready = vi.fn();
        const startup = resumeDmErasures().then(ready);
        await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
        expect(ready).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(3500);
        expect(ready).toHaveBeenCalledOnce();
        expect(slots.has(author)).toBe(true);
        expect(localStorage.getItem(cleanup)).toBe(account.id);
        writer.resolve();
        await startup;
        await vi.waitFor(() => expect(localStorage.getItem(cleanup)).toBeNull());
        expect([...slots]).toEqual([other, 'pending/' + other]);
      } finally {
        writer.resolve();
        vi.useRealTimers();
      }
    });

    it('rechecks the pending target after waiting for the author lock', async () => {
      const { slots } = vault();
      fake.database.clear();
      localStorage.setItem(cleanup, account.id);
      const request = vi.fn(async (key: string, run: () => Promise<void>) => {
        if (key === lock) localStorage.removeItem(cleanup);
        await run();
      });
      vi.stubGlobal('navigator', { locks: { request } });
      await resumeDmErasures();
      expect(request).toHaveBeenCalledWith(lock, expect.any(Function));
      expect(slots.has(author)).toBe(true);
    });
  });

  it('forgets only the deleted account’s saved subscription order after a successful deletion', async () => {
    const ownKey = 'seedit:subscription-order:' + account.id;
    const otherKey = 'seedit:subscription-order:second';
    localStorage.setItem(ownKey, '["one.bso"]');
    localStorage.setItem(otherKey, '["two.bso"]');
    fake.deleteAccount.mockRejectedValueOnce(new Error('offline'));
    await expect(deleteAccountAfterStarterWrites(account.name)).rejects.toThrow('offline');
    expect(localStorage.getItem(ownKey)).toBe('["one.bso"]');
    deleteCanFinish.resolve();
    await deleteAccountAfterStarterWrites(account.name);
    expect(localStorage.getItem(ownKey)).toBeNull();
    expect(localStorage.getItem(otherKey)).toBe('["two.bso"]');
  });

  it('clears saved addresses before durable deletion and rejects a stale tab writing them back', async () => {
    const key = 'seedit:subscription-order:' + account.id;
    localStorage.setItem(key, '["one.bso"]');
    const deletion = deleteAccountAfterStarterWrites(account.name);
    await vi.waitFor(() => expect(fake.database.has(account.id)).toBe(false));
    const during = localStorage.getItem(key);
    deleteCanFinish.resolve();
    await deletion;
    expect(writePreference('subscription-order', account.id, ['written-from-old-tab.bso'])).toBe(false);
    expect(during).toBeNull();
    expect(localStorage.getItem(key)).toBeNull();
  });

  it('does not silently leave a stored list behind when removing it fails', async () => {
    const key = 'seedit:subscription-order:' + account.id;
    localStorage.setItem(key, '["one.bso"]');
    const remove = vi.spyOn(Storage.prototype, 'removeItem').mockImplementationOnce(() => {
      throw new Error('removal blocked');
    });
    deleteCanFinish.resolve();
    try {
      await deleteAccountAfterStarterWrites(account.name);
      expect(localStorage.getItem(key) ?? '').not.toContain('one.bso');
    } finally {
      remove.mockRestore();
    }
  });

  it('does not block a deletion in a session with read-only storage and no saved list', async () => {
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('writes blocked');
    });
    deleteCanFinish.resolve();
    try {
      await deleteAccountAfterStarterWrites(account.name);
      expect(fake.database.has(account.id)).toBe(false);
    } finally {
      set.mockRestore();
    }
  });

  it('continues account deletion after clearing the saved order even if writing a marker still fails', async () => {
    const key = 'seedit:subscription-order:' + account.id;
    localStorage.setItem(key, '["one.bso"]');
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('writes blocked');
    });
    deleteCanFinish.resolve();
    try {
      await deleteAccountAfterStarterWrites(account.name);
      expect(fake.database.has(account.id)).toBe(false);
      expect(localStorage.getItem(key)).toBeNull();
    } finally {
      set.mockRestore();
    }
  });

  it('keeps the original error and releases a surviving account when restoring its order fails', async () => {
    localStorage.setItem('seedit:subscription-order:' + account.id, '["one.bso"]');
    const set = vi.spyOn(Storage.prototype, 'setItem');
    fake.deleteAccount.mockImplementationOnce(async () => {
      set.mockImplementation(() => {
        throw new Error('order restore blocked');
      });
      throw new Error('account deletion failed');
    });
    try {
      await expect(deleteAccountAfterStarterWrites(account.name)).rejects.toThrow('account deletion failed');
    } finally {
      set.mockRestore();
    }
    expect(writePreference('subscription-order', account.id, ['new.bso'])).toBe(true);
  });

  it.each([true, false])('rechecks unreadable metadata before a later save when account survival is %s', async (survives) => {
    const key = 'seedit:subscription-order:' + account.id;
    localStorage.setItem(key, '["one.bso"]');
    fake.readMetadata.mockRejectedValueOnce(new Error('metadata unavailable'));
    fake.deleteAccount.mockImplementationOnce(async () => {
      if (!survives) fake.database.delete(account.id);
      throw new Error('account deletion failed');
    });
    await expect(deleteAccountAfterStarterWrites(account.name)).rejects.toThrow('account deletion failed');
    expect(localStorage.getItem(key)).toBeNull();
    await savePreference('subscription-order', account.id, ['new.bso']);
    expect(fake.readMetadata).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem(key)).toBe(survives ? '["new.bso"]' : null);
  });

  it('discards an old recovery result when a second deletion also fails to read metadata', async () => {
    const key = 'seedit:subscription-order:' + account.id;
    const metadata = createDeferred();
    fake.deleteAccount.mockRejectedValueOnce(new Error('before removal'));
    fake.readMetadata.mockRejectedValueOnce(new Error('unavailable'));
    await expect(deleteAccountAfterStarterWrites(account.name)).rejects.toThrow('before removal');
    fake.readMetadata.mockImplementationOnce(async () => {
      await metadata.promise;
      return [account.id];
    });
    const pending = savePreference('subscription-order', account.id, ['obsolete.bso']);
    fake.deleteAccount.mockImplementationOnce(async () => {
      fake.database.delete(account.id);
      throw new Error('after removal');
    });
    fake.readMetadata.mockRejectedValueOnce(new Error('unavailable'));
    await expect(deleteAccountAfterStarterWrites(account.name)).rejects.toThrow('after removal');
    metadata.resolve();
    await pending;
    expect(localStorage.getItem(key)).toBeNull();
    expect(writePreference('subscription-order', account.id, ['stale.bso'])).toBe(false);
  });

  it('can reorder again after a reload interrupts deletion before the account was unlisted', async () => {
    const key = 'seedit:subscription-order:' + account.id;
    // A prior document closed while waiting for the account queue. No rollback callback survived.
    localStorage.setItem('seedit:retired:' + account.id, 'abandoned-attempt');
    await savePreference('subscription-order', account.id, ['manual.bso']);
    expect(localStorage.getItem(key)).toBe('["manual.bso"]');
    expect(communityPreferences.getState().get(preferenceKey('subscription-order', account.id))).toEqual(['manual.bso']);
  });

  it('keeps the previous display order while an in-progress deletion rejects a move and then rolls back', async () => {
    const key = 'seedit:subscription-order:' + account.id;
    await savePreference('subscription-order', account.id, ['old.bso']);
    const pending = createDeferred();
    fake.deleteAccount.mockImplementationOnce(async () => {
      await pending.promise;
      throw new Error('before removal');
    });
    const deletion = deleteAccountAfterStarterWrites(account.name);
    await vi.waitFor(() => expect(fake.deleteAccount).toHaveBeenCalledOnce());
    await savePreference('subscription-order', account.id, ['attempt.bso']);
    expect(localStorage.getItem(key)).toBeNull();
    pending.resolve();
    await expect(deletion).rejects.toThrow('before removal');
    expect(localStorage.getItem(key)).toBe('["old.bso"]');
    expect(communityPreferences.getState().get(preferenceKey('subscription-order', account.id))).toEqual(['old.bso']);
  });

  it('shares an interrupted deletion check and saves the most recent move', async () => {
    localStorage.setItem('seedit:retired:' + account.id, 'abandoned-attempt');
    const pending = createDeferred();
    fake.readMetadata.mockImplementation(async () => {
      await pending.promise;
      return [account.id];
    });
    const first = savePreference('subscription-order', account.id, ['first.bso']);
    const second = savePreference('subscription-order', account.id, ['second.bso']);
    pending.resolve();
    await Promise.all([first, second]);
    expect(fake.readMetadata).toHaveBeenCalledOnce();
    expect(localStorage.getItem('seedit:subscription-order:' + account.id)).toBe('["second.bso"]');
    expect(communityPreferences.getState().get(preferenceKey('subscription-order', account.id))).toEqual(['second.bso']);
  });

  it('removes a stale write even if the account is retired during the write', () => {
    const key = 'seedit:subscription-order:' + account.id;
    const set = Storage.prototype.setItem;
    const race = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce((name, value) => {
      set.call(localStorage, 'seedit:retired:' + account.id, '1');
      set.call(localStorage, name, value);
    });
    try {
      expect(writePreference('subscription-order', account.id, ['old-tab.bso'])).toBe(false);
      expect(localStorage.getItem(key)).toBeNull();
    } finally {
      race.mockRestore();
    }
  });

  it('never restores an order on a late failure after durable account deletion', async () => {
    const key = 'seedit:subscription-order:' + account.id;
    localStorage.setItem(key, '["one.bso"]');
    fake.deleteAccount.mockImplementationOnce(async () => {
      fake.database.delete(account.id);
      throw new Error('metadata reload failed');
    });
    await expect(deleteAccountAfterStarterWrites(account.name)).rejects.toThrow('metadata reload failed');
    expect(localStorage.getItem(key)).toBeNull();
    expect(writePreference('subscription-order', account.id, ['stale.bso'])).toBe(false);
  });

  it('retires ignored roles along with subscription order and blocks a stale tab from restoring them', async () => {
    const key = 'seedit:ignored-roles:' + account.id;
    localStorage.setItem(key, '["one.bso"]');
    deleteCanFinish.resolve();
    await deleteAccountAfterStarterWrites(account.name);
    expect(writePreference('ignored-roles', account.id, ['two.bso'])).toBe(false);
    expect(localStorage.getItem(key)).toBeNull();
  });

  it('deletes the account only after a default-communities write in flight has landed', async () => {
    const writeCanLand = createDeferred();
    fake.addAccount.mockImplementation(async (nextAccount: StarterAccount) => {
      await writeCanLand.promise;
      fake.database.set(nextAccount.id, nextAccount);
    });

    const write = persistStarterAccountUpdate(account.id, addStarterSubscription);
    const deletion = deleteAccountAfterStarterWrites(account.name);
    // The write lands and finishes before the delete would drop the account from the store.
    writeCanLand.resolve();
    await write;
    deleteCanFinish.resolve();
    await deletion;

    expect(fake.database.has(account.id)).toBe(false);
    expect(fake.state.accounts[account.id]).toBeUndefined();
  });

  it('deletes the account only after a write in flight has landed when the delete would drop the store entry first', async () => {
    const writeCanLand = createDeferred();
    fake.addAccount.mockImplementation(async (nextAccount: StarterAccount) => {
      await writeCanLand.promise;
      fake.database.set(nextAccount.id, nextAccount);
    });
    // Nothing holds the delete back once it starts, so it would drop the store entry before the write lands.
    deleteCanFinish.resolve();

    const write = persistStarterAccountUpdate(account.id, addStarterSubscription);
    const deletion = deleteAccountAfterStarterWrites(account.name);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.deleteAccount).not.toHaveBeenCalled();

    writeCanLand.resolve();
    await write;
    await deletion;

    expect(fake.deleteAccount).toHaveBeenCalledWith(account.name);
    expect(fake.database.has(account.id)).toBe(false);
    expect(fake.state.accounts[account.id]).toBeUndefined();
  });

  it('still deletes the account when the write in flight fails', async () => {
    fake.addAccount.mockRejectedValue(new Error('database write failed'));
    deleteCanFinish.resolve();

    const write = persistStarterAccountUpdate(account.id, addStarterSubscription);
    await deleteAccountAfterStarterWrites(account.name);

    await expect(write).rejects.toThrow('database write failed');
    expect(fake.deleteAccount).toHaveBeenCalledWith(account.name);
    expect(fake.database.has(account.id)).toBe(false);
  });

  it('refuses a default-communities write requested while the account is being deleted', async () => {
    const deletion = deleteAccountAfterStarterWrites(account.name);
    await vi.waitFor(() => expect(fake.deleteAccount).toHaveBeenCalled());

    await expect(persistStarterAccountUpdate(account.id, addStarterSubscription)).rejects.toThrow('Account disappeared while updating default communities');
    deleteCanFinish.resolve();
    await deletion;

    expect(fake.addAccount).not.toHaveBeenCalled();
    expect(fake.database.has(account.id)).toBe(false);
  });

  it('joins a deletion already in progress, so writes stay refused until the account is gone', async () => {
    const firstDeletion = deleteAccountAfterStarterWrites(account.name);
    await vi.waitFor(() => expect(fake.deleteAccount).toHaveBeenCalled());
    const secondDeletion = deleteAccountAfterStarterWrites(account.name);
    await new Promise((resolve) => setTimeout(resolve, 0));

    await expect(persistStarterAccountUpdate(account.id, addStarterSubscription)).rejects.toThrow('Account disappeared while updating default communities');
    deleteCanFinish.resolve();
    await Promise.all([firstDeletion, secondDeletion]);

    expect(fake.deleteAccount).toHaveBeenCalledTimes(1);
    expect(fake.addAccount).not.toHaveBeenCalled();
    expect(fake.database.has(account.id)).toBe(false);
  });
});
