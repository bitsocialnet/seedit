import { stripMediaMetadata, uploadToForge } from '../../lib/media-hosting';

export const screenshotTypes = ['image/png', 'image/jpeg', 'image/webp'];
export const validScreenshots = (files: File[]) =>
  files.length <= 4 && files.every((file) => screenshotTypes.includes(file.type) && file.size > 0 && file.size <= 10_000_000);

// Retrying the same draft after a declined challenge should not create new uploads.
const uploads = new WeakMap<File, string>();
export const uploadScreenshots = async (files: File[], signal: AbortSignal) => {
  if (!validScreenshots(files)) throw new Error('upload');
  if (!files.length) return [];
  const urls = [];
  // Each Forge upload can open a Turnstile prompt. Run one at a time and
  // stop at the first failure instead of publishing the remaining files.
  for (const file of files) {
    signal.throwIfAborted();
    let url = uploads.get(file);
    if (!url) {
      const clean = await stripMediaMetadata(file);
      const image = new File([clean], 'screenshot.' + file.type.split('/')[1], { type: file.type });
      signal.throwIfAborted();
      // Reports contain URLs, not embedded previews. Keep the assigned URL
      // while Forge moderates the image, without downloading it again.
      const result = await uploadToForge(image, { signal, pendingServeWaitMs: 0 });
      url = result.url;
      uploads.set(file, url);
    }
    urls.push(url);
  }
  return urls;
};
