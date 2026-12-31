import { dmErasurePrefix, dmStorageKeys } from './dm-storage-keys';
import { resumeAfterFailedDeletion, retiredKey } from './utils/community-preferences';

// Keep this optional chunk independent of the app entry graph. Only the
// public author and local storage key names cross the lazy import.
type Installation = ReturnType<typeof dmStorageKeys> & { author: string };

// Explicit local erasure must still work after an upgrade to a build with
// messaging turned off. Never load the SDK or read keys or transcripts.
const openExistingVault = async (owner: Installation) => {
  const name = 'bitsocial-chat-m1-v1';
  if (!globalThis.indexedDB) {
    // Enrollment can already have saved keys before the first publication.
    if (localStorage.getItem(owner.generation) || localStorage.getItem(owner.marker) || localStorage.getItem(dmErasurePrefix + owner.author)) {
      throw new Error('Private message storage is unavailable. Try again before deleting the account.');
    }
    return;
  }
  if (indexedDB.databases && !(await indexedDB.databases()).some((db) => db.name === name)) return;
  return new Promise<IDBDatabase | undefined>((resolve, reject) => {
    const request = indexedDB.open(name);
    // Older engines cannot enumerate databases. Abort creation if it was
    // absent, including a deletion between enumeration and this open.
    let missing = false;
    request.onupgradeneeded = () => {
      missing = true;
      request.transaction?.abort();
    };
    request.onerror = (event) => {
      if (!missing) return reject(request.error);
      event.preventDefault();
      resolve(undefined);
    };
    request.onsuccess = () => resolve(request.result);
  });
};

const removeDevice = (db: IDBDatabase, author: string) =>
  new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('devices', 'readwrite', { durability: 'strict' });
    const devices = transaction.objectStore('devices');
    devices.delete(author);
    devices.delete('pending/' + author);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new DOMException('Write aborted', 'AbortError'));
  });

const erase = async (owner: Installation, db?: IDBDatabase) => {
  let failed = false;
  try {
    if (db) {
      await removeDevice(db, owner.author).catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) throw error;
        return removeDevice(db, owner.author);
      });
    }
  } catch {
    failed = true;
  }
  // The two stores are independent. Still remove local read markers if
  // permanent storage errors prevented the device transaction from committing.
  try {
    const { marker, generation } = owner;
    for (const key of Object.keys(localStorage)) {
      if (key === marker || key.startsWith(marker + '/') || key === generation) localStorage.removeItem(key);
    }
  } catch {
    failed = true;
  }
  if (failed) throw new Error('Some private messages or keys could not be erased from this browser. Reload Seedit to retry cleanup.');
};

const withDeviceLock = (author: string, run: () => Promise<void>) => navigator.locks?.request('bitsocial-chat/m1/' + author, run) ?? run();

export const withDmErasure = (author: string, id: string, removeAccount: () => Promise<void>, accountSurvives: () => boolean | undefined) =>
  withDeviceLock(author, async () => {
    const owner = { author, ...dmStorageKeys(id) };
    const key = dmErasurePrefix + author;
    const previous = localStorage.getItem(key);
    if (previous && previous !== id) throw new Error('Private message cleanup is pending. Reload Seedit to retry.');
    const db = await openExistingVault(owner);
    try {
      // Record only the public author and local account ID, before removing
      // the last account mapping. Fail before deletion if this cannot be saved.
      if (db || localStorage.getItem(owner.marker) || localStorage.getItem(owner.generation)) localStorage.setItem(key, id);
      try {
        await removeAccount();
      } finally {
        const survives = accountSurvives();
        if (survives === false) await erase(owner, db);
        if (survives !== undefined) localStorage.removeItem(key);
      }
    } finally {
      db?.close();
    }
  });

export const resumeErasures = async (pending: string[], accountExists: (id: string) => Promise<boolean | undefined>) => {
  // Independent owners can recover even if one database operation fails.
  await Promise.allSettled(
    pending.map(async (key) => {
      const author = key.slice(dmErasurePrefix.length);
      const id = localStorage.getItem(key);
      if (!id || !/^12D3KooW[1-9A-HJ-NP-Za-km-z]{44}$/.test(author)) return;
      await withDeviceLock(author, async () => {
        if (localStorage.getItem(key) !== id) return;
        const survives = await accountExists(id);
        if (survives === undefined || localStorage.getItem(key) !== id) return;
        if (survives) {
          // A closed tab may have left both markers. The retirement helper
          // uses ifAvailable and rechecks membership without waiting on a
          // live deletion that holds the retirement lock and needs this one.
          if (localStorage.getItem(retiredKey(id)) && !(await resumeAfterFailedDeletion(id, accountExists))) return;
        } else {
          const owner = { author, ...dmStorageKeys(id) };
          const db = await openExistingVault(owner);
          try {
            await erase(owner, db);
          } finally {
            db?.close();
          }
        }
        if (localStorage.getItem(key) === id) localStorage.removeItem(key);
      });
    }),
  );
};
