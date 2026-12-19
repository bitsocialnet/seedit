import protocolClient, { setPkcJs } from '@bitsocial/bitsocial-react-hooks/dist/lib/pkc-js/index.js';
import { migrateProviderDefaults } from './provider-defaults';

// Hooks create clients for every stored account before React mounts. Apply the same migration
// on that first connection, preserving the lazy client and its static address/CID helpers.
setPkcJs(
  new Proxy(protocolClient.PKC, {
    apply(createClient, receiver, args) {
      if (args[0]) args[0] = migrateProviderDefaults(args[0], 'client');
      return Reflect.apply(createClient, receiver, args);
    },
  }),
);
