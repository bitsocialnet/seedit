import { NATIVE_DMS_ENABLED } from '../constants/native-dms';
import type { DmSdk } from './dm-types';

const checkDevice = () => {
  if (!NATIVE_DMS_ENABLED || !navigator.locks || !crypto.subtle || !globalThis.indexedDB) throw new Error('unsupported-device');
};

// Listing the names doesn't open a database or require WASM. If a browser
// cannot list them, let M1 check for an interrupted enrollment itself.
export const hasDmVault = async () => {
  checkDevice();
  if (!indexedDB.databases) return true;
  return (await indexedDB.databases()).some(({ name }) => name === 'bitsocial-chat-m1-v1');
};

// Optional generated module. Ordinary builds need neither Rust nor bitsocial-chat.
let loading: Promise<DmSdk> | undefined;
export const loadDmSdk = async (): Promise<DmSdk> => {
  checkDevice();
  const modules = import.meta.glob<{ load: () => Promise<DmSdk> }>('/.cache/native-dm/native-dm-sdk.mjs');
  const load = modules['/.cache/native-dm/native-dm-sdk.mjs'];
  if (!load) throw new Error('unsupported-device');
  if (loading) return loading;
  // A direct first visit can finish loading the client before the new worker
  // starts intercepting requests. Give it a chance to fill those cache gaps.
  const installing = !navigator.serviceWorker?.controller && navigator.serviceWorker?.ready;
  loading = load()
    .then((entry) => entry.load())
    .then((client) => {
      if (installing) void installing.then(({ active }) => active?.postMessage({ type: 'CACHE_NATIVE_DM_CLIENT' })).catch(() => undefined);
      return client;
    })
    .catch((error: unknown) => {
      loading = undefined;
      throw error;
    });
  return loading;
};
