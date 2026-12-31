import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ProviderId, UploadMode } from '../lib/media-hosting';

interface MediaHostingStore {
  uploadMode: UploadMode;
  preferredProvider: ProviderId;
  providerOrder?: ProviderId[];
  setProviderOrder: (providers: ProviderId[], mode: 'ordered' | 'random') => void;
  setUploadMode: (mode: UploadMode) => void;
  setPreferredProvider: (provider: ProviderId) => void;
}

// Forge Images is the default everywhere: it is the one provider the web app can upload to,
// and the desktop and Android apps can choose another provider or a list in the preferences.
const useMediaHostingStore = create<MediaHostingStore>()(
  persist(
    (set) => ({
      uploadMode: 'preferred',
      preferredProvider: 'forge',
      providerOrder: undefined,
      setProviderOrder: (providerOrder, uploadMode) => set({ providerOrder, uploadMode }),
      setUploadMode: (mode) => set({ uploadMode: mode }),
      setPreferredProvider: (provider) => set({ preferredProvider: provider }),
    }),
    { name: 'media-hosting-storage' },
  ),
);

export default useMediaHostingStore;
