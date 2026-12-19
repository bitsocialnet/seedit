import protocolClient, { setPkcJs } from '@bitsocial/bitsocial-react-hooks/dist/lib/pkc-js/index.js';
import { DEFAULT_IPFS_GATEWAY_URLS, migrateProviderDefaults } from './provider-defaults';

// Hooks create clients for every stored account before React mounts. Apply the same migration
// on that first connection, preserving the lazy client and its static address/CID helpers.
setPkcJs(
  new Proxy(protocolClient.PKC, {
    apply(createClient, receiver, args) {
      const [options] = args;
      if (options) {
        const migrated = migrateProviderDefaults(options);
        // pkc-js supplies its own older gateway fallback even when using a local node.
        args[0] =
          !migrated.pkcRpcClientsOptions?.length && migrated.ipfsGatewayUrls === undefined ? { ...migrated, ipfsGatewayUrls: [...DEFAULT_IPFS_GATEWAY_URLS] } : migrated;
      }
      return Reflect.apply(createClient, receiver, args);
    },
  }),
);
