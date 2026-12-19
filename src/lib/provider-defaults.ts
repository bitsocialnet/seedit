const addedRouters = ['https://routerofbitsocial.xyz', 'https://bsotracker.online'];
const plebBot = 'https://peers.pleb.bot';
const routing = 'https://routing.lol';
const plebPubsub = 'https://peers.plebpubsub.xyz';
const forumIndex = 'https://peers.forumindex.com';
const ipfsGateway = 'https://ipfsgateway.xyz';
const pubsubProvider = 'https://pubsubprovider.xyz/api/v0';

export const DEFAULT_HTTP_ROUTER_URLS = [plebBot, routing, ...addedRouters];
export const DEFAULT_IPFS_GATEWAY_URLS = [ipfsGateway, 'https://gateway.routing.lol', 'https://gateway.routerofbitsocial.xyz'];
export const DEFAULT_PUBSUB_URLS = [pubsubProvider, 'https://pubsub.routing.lol/api/v0'];

// Match only sequences we shipped, including the order produced by accepting all additions
// in the old settings dialog. Reordering or accepting only some additions is a customization.
const oldBrowserRouters = [routing, plebBot, plebPubsub, forumIndex];
const oldElectronRouters = [plebBot, routing, forumIndex, plebPubsub];
const oldPureP2PRouters = [plebPubsub, routing, plebBot];
const legacyRouters = [
  oldPureP2PRouters,
  oldBrowserRouters,
  oldElectronRouters,
  [...oldBrowserRouters, ...addedRouters],
  [...oldElectronRouters, ...addedRouters],
  [...oldPureP2PRouters, forumIndex, ...addedRouters],
];
const legacyGateways = [ipfsGateway, 'https://gateway.plebpubsub.xyz', 'https://gateway.forumindex.com'];
const legacyPubsub = [pubsubProvider, 'https://plebpubsub.xyz/api/v0', 'https://rannithepleb.com/api/v0'];

export type ProviderOptions = {
  httpRoutersOptions?: string[];
  ipfsGatewayUrls?: string[];
  pubsubKuboRpcClientsOptions?: unknown[];
  pubsubHttpClientsOptions?: unknown[];
  libp2pJsClientsOptions?: unknown[];
  kuboRpcClientsOptions?: unknown[];
  pkcRpcClientsOptions?: string[];
};

const matches = (list: unknown, previous: string[]) => Array.isArray(list) && list.length === previous.length && previous.every((url, index) => list[index] === url);

// An empty list is explicit. Missing gateway and pubsub lists are normal for node transports.
// Retain object identity when nothing changed so startup never re-saves an up-to-date account.
export const migrateProviderDefaults = <T extends ProviderOptions>(options: T, target: 'account' | 'client' = 'account'): T => {
  const rpc = Boolean(options.pkcRpcClientsOptions?.length);
  const gatewayMode = !rpc && !options.libp2pJsClientsOptions?.length && !options.kuboRpcClientsOptions?.length;
  const { httpRoutersOptions, ipfsGatewayUrls, pubsubKuboRpcClientsOptions } = options;
  const routers = (httpRoutersOptions === undefined && !rpc) || legacyRouters.some((list) => matches(httpRoutersOptions, list));
  // Even a local node gets pkc-js's older gateway fallback. Override it on the client only.
  const gateways = (ipfsGatewayUrls === undefined && (gatewayMode || (target === 'client' && !rpc))) || matches(ipfsGatewayUrls, legacyGateways);
  const pubsub =
    (pubsubKuboRpcClientsOptions === undefined && gatewayMode && options.pubsubHttpClientsOptions === undefined) || matches(pubsubKuboRpcClientsOptions, legacyPubsub);
  if (!routers && !gateways && !pubsub) return options;

  return {
    ...options,
    ...(routers && { httpRoutersOptions: [...DEFAULT_HTTP_ROUTER_URLS] }),
    ...(gateways && { ipfsGatewayUrls: [...DEFAULT_IPFS_GATEWAY_URLS] }),
    ...(pubsub && { pubsubKuboRpcClientsOptions: [...DEFAULT_PUBSUB_URLS] }),
  };
};
