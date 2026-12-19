import { BsoResolver } from '@bitsocial/bso-resolver';

export const DEFAULT_ETH_RPC_URL = 'https://ethereum-rpc.publicnode.com';
export const DEFAULT_ETH_RPC_URLS = [
  DEFAULT_ETH_RPC_URL,
  'https://eth.drpc.org',
  'https://ethereum.publicnode.com',
  'https://rpc.mevblocker.io',
  'https://1rpc.io/eth',
  'https://eth-pokt.nodies.app',
];

const getProviderLabel = (provider) => {
  try {
    return new URL(provider).hostname;
  } catch {
    return provider;
  }
};

export const createBsoNameResolvers = (providers = DEFAULT_ETH_RPC_URLS) =>
  providers.map(
    (provider) =>
      new BsoResolver({
        key: `bso-${getProviderLabel(provider)}`,
        provider,
      }),
  );

export const createDefaultPkcOptions = ({ dataPath }) => ({
  dataPath,
  kuboRpcClientsOptions: [{ url: 'http://localhost:50019/api/v0' }],
  ipfsGatewayUrls: ['https://ipfsgateway.xyz', 'https://gateway.routing.lol', 'https://gateway.routerofbitsocial.xyz'],
  httpRoutersOptions: ['https://peers.pleb.bot', 'https://routing.lol', 'https://routerofbitsocial.xyz', 'https://bsotracker.online'],
  nameResolvers: createBsoNameResolvers(),
});
