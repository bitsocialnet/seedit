import { getEnabledProviders, getMediaHostingRuntime, getRuntimeProviders, resolveUploadSettings, type ProviderId } from '../lib/media-hosting';
import useMediaHostingStore from '../stores/use-media-hosting-store';
import { useProviderAvailability } from './use-provider-availability';

/** Where uploads go: a single provider, a shuffled or ordered list, or none. Both interfaces' settings pages use it. */
const useMediaHostingOptions = () => {
  const storedUploadMode = useMediaHostingStore((state) => state.uploadMode);
  const storedPreferredProvider = useMediaHostingStore((state) => state.preferredProvider);
  const setUploadMode = useMediaHostingStore((state) => state.setUploadMode);
  const setPreferredProvider = useMediaHostingStore((state) => state.setPreferredProvider);
  const providerOrder = useMediaHostingStore((state) => state.providerOrder);
  const setProviderOrder = useMediaHostingStore((state) => state.setProviderOrder);
  const runtime = getMediaHostingRuntime();
  // Only the providers this runtime can upload to: the web app has no CORS-free route to the others.
  const providers = getRuntimeProviders(runtime);
  const settings = { mode: storedUploadMode, preferredProvider: storedPreferredProvider, providerOrder, runtime };
  const { mode, preferredProvider } = resolveUploadSettings(settings);
  const selectedProviders = getEnabledProviders(settings);
  const availability = useProviderAvailability(runtime);

  return {
    runtime,
    providers,
    mode,
    preferredProvider,
    isUnavailable: (id: ProviderId) => availability[id] === 'unavailable',
    // A lone provider stays selectable: a probe that failed on a slow network or behind a blocker
    // would otherwise leave no way back from None, and uploads try it regardless.
    isSelectable: (id: ProviderId) => !(availability[id] === 'unavailable' && providers.length > 1),
    selectedProviders,
    selectRandom: () => setUploadMode('random'),
    // Entering priority mode from a single host does not opt in to sharing a file with any other host.
    selectOrdered: () => setProviderOrder(mode === 'none' ? (providerOrder ?? []) : selectedProviders, 'ordered'),
    toggleProvider: (id: ProviderId) => {
      const updated = selectedProviders.includes(id) ? selectedProviders.filter((item) => item !== id) : [...selectedProviders, id];
      setProviderOrder(updated, mode === 'random' ? 'random' : 'ordered');
    },
    moveProvider: (id: ProviderId, direction: -1 | 1) => {
      const index = selectedProviders.indexOf(id);
      const next = index + direction;
      if (index < 0 || next < 0 || next >= selectedProviders.length) return;
      const updated = [...selectedProviders];
      updated.splice(index, 1);
      updated.splice(next, 0, id);
      setProviderOrder(updated, 'ordered');
    },
    selectNone: () => setUploadMode('none'),
    selectProvider: (id: ProviderId) => {
      setPreferredProvider(id);
      setUploadMode('preferred');
    },
  };
};

export default useMediaHostingOptions;
