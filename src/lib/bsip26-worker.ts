import { deriveMaster } from './bsip26-argon.js';

// A short-lived worker keeps the UI responsive and releases the 64 MiB WASM heap after every attempt.
self.onmessage = async ({ data }: MessageEvent<{ password: Uint8Array; salt: Uint8Array }>) => {
  try {
    self.postMessage(await deriveMaster(data.password, data.salt));
  } catch {
    self.postMessage(null);
  }
};
