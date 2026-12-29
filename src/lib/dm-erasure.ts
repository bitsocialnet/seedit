import type { dmStorageKeys } from './dm-storage-keys';

// Keep this optional chunk independent of the app entry graph. Only the
// public author and local storage key names cross the lazy import.
type Installation = ReturnType<typeof dmStorageKeys> & { author: string };

// Explicit local erasure must still work after an upgrade to a build with
// messaging turned off. Never load the SDK or read keys or transcripts.
const openExistingVault = async (owner: Installation) => {
  const name = 'bitsocial-chat-m1-v1';
  if (!globalThis.indexedDB) {
    // Enrollment can already have saved keys before the first publication.
    if (localStorage.getItem(owner.generation) || localStorage.getItem(owner.marker)) {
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
  if (failed) throw new Error('Some private messages or keys could not be erased from this browser.');
};

export const withDmErasure = (owner: Installation, removeAccount: (erase: () => Promise<void>) => Promise<void>) => {
  const run = async () => {
    // Preflight under the same lock as M1 writes, while account removal
    // can still be retried if the browser blocks storage access.
    const db = await openExistingVault(owner);
    try {
      await removeAccount(() => erase(owner, db));
    } finally {
      db?.close();
    }
  };
  return navigator.locks?.request('bitsocial-chat/m1/' + owner.author, run) ?? run();
};
