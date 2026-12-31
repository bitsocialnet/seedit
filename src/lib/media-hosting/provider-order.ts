import type { MediaHostingRuntime, ProviderId, UploadMode } from './types';
import { getRuntimeProviders } from './providers';
import type { ProviderAvailabilitySnapshot } from './provider-availability';

/** Fisher-Yates shuffle. Returns a new shuffled copy. */
export function getRandomOrder(providers: readonly ProviderId[], rng: () => number = Math.random): ProviderId[] {
  const result = [...providers];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export interface UploadSettings {
  mode: UploadMode;
  preferredProvider: ProviderId;
  runtime: MediaHostingRuntime;
  // Existing Random settings have no saved list. An empty list is an explicit choice.
  providerOrder?: readonly ProviderId[];
}

function selectedProviders({ mode, providerOrder }: UploadSettings, supported: ProviderId[]): ProviderId[] {
  if (mode === 'random' && providerOrder === undefined) return supported;
  if (!Array.isArray(providerOrder)) return [];
  return [...new Set<ProviderId>(providerOrder)].filter((id) => supported.includes(id));
}

/** A saved list must never switch to a different upload destination on a less capable runtime. */
export function resolveUploadSettings(options: UploadSettings): Pick<UploadSettings, 'mode' | 'preferredProvider'> {
  const providers = getRuntimeProviders(options.runtime).map((provider) => provider.id);
  const preferredProvider = providers.includes(options.preferredProvider) ? options.preferredProvider : (providers[0] ?? options.preferredProvider);
  if (!providers.length) return { mode: 'none', preferredProvider };
  if (providers.length === 1 && (options.mode === 'random' || options.mode === 'ordered')) {
    return { mode: selectedProviders(options, providers).length ? 'preferred' : 'none', preferredProvider };
  }
  return { mode: options.mode, preferredProvider };
}

/** Keep selection order for display and file support checks. Only an upload shuffles the list. */
export function getEnabledProviders(options: UploadSettings & { availability?: ProviderAvailabilitySnapshot }): ProviderId[] {
  const { mode, preferredProvider } = resolveUploadSettings(options);
  const supported = getRuntimeProviders(options.runtime)
    .map((provider) => provider.id)
    .filter((id) => options.availability?.[id] !== 'unavailable');

  if (mode === 'preferred') return supported.includes(preferredProvider) ? [preferredProvider] : [];
  if (mode === 'ordered' || mode === 'random') return selectedProviders(options, supported);
  return [];
}

/** Get ordered provider list for an upload attempt. */
export function getProviderOrder(options: Parameters<typeof getEnabledProviders>[0]): ProviderId[] {
  const providers = getEnabledProviders(options);
  return options.mode === 'random' ? getRandomOrder(providers) : providers;
}
