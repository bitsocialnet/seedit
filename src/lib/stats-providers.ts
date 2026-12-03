export interface StatsProvider {
  apiUrl: string;
  id: string;
  name: string;
  siteUrl: string;
}

/**
 * Services that serve each default community's most popular post so the home page's recent posts card does not have to
 * load every community over P2P first. They are tried in order, and pure P2P loading is the fallback when all fail.
 */
export const STATS_PROVIDERS: readonly StatsProvider[] = [
  {
    apiUrl: 'https://stats.bitsocial.net',
    id: 'stats-bitsocial-net',
    name: 'stats.bitsocial.net',
    siteUrl: 'https://stats.bitsocial.net',
  },
];

export const PURE_P2P_STATS_STORAGE_KEY = 'seedit-pure-p2p-stats';

export const getStatsProviderUrl = (provider: StatsProvider): string => {
  const apiBase = provider.apiUrl.endsWith('/') ? provider.apiUrl : `${provider.apiUrl}/`;
  return new URL('api/v1/seedit/communities', apiBase).href;
};
