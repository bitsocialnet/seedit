import { describe, expect, it } from 'vitest';
import {
  getDefaultElectronConfig,
  getDefaultWebConfig,
  processImportedAccount,
  readImportedAccountAddresses,
  rememberImportedAccountAddress,
} from './account-import-utils';
import { shouldUpgradeBrowserPureP2PAccount } from '../p2p-runtime';

const browserWindow = {} as Window;

describe('imported account metadata', () => {
  it('rejects invalid backup shapes before calling hooks', () => {
    expect(() => processImportedAccount('null', false, browserWindow)).toThrow('Account backup must be a JSON object.');
    expect(() => processImportedAccount('{}', false, browserWindow)).toThrow('Account backup is missing account data.');
  });

  it('preserves legacy, short-address, and custom account names', () => {
    for (const name of ['Account 1', 'Account dress', 'Personal']) {
      const result = JSON.parse(processImportedAccount(JSON.stringify({ account: { name } }), false, browserWindow));
      expect(result.account.name).toBe(name);
    }
  });

  it('merges owned communities into subscriptions without duplicates', () => {
    const result = JSON.parse(
      processImportedAccount(
        JSON.stringify({
          account: {
            communities: { 'business.bso': {}, 'music.bso': {} },
            subscriptions: ['business.bso', 'technology.bso'],
          },
        }),
        false,
        browserWindow,
      ),
    );

    expect(result.account.subscriptions).toEqual(['business.bso', 'technology.bso', 'music.bso']);
  });

  it('tracks every imported address while maintaining the legacy latest-address key', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    };

    rememberImportedAccountAddress('address-1', storage);
    rememberImportedAccountAddress('address-2', storage);

    expect(readImportedAccountAddresses(storage)).toEqual(['address-1', 'address-2']);
    expect(storage.getItem('importedAccountAddress')).toBe('address-2');
  });
});

describe('account import PKC options', () => {
  it('includes only supported chain providers in platform defaults', () => {
    expect(Object.keys(getDefaultWebConfig().chainProviders ?? {})).toEqual(['eth']);
    expect(Object.keys(getDefaultElectronConfig().chainProviders ?? {})).toEqual(['eth']);
  });

  it('keeps only supported providers from current and legacy locations', () => {
    const importedAccount = {
      account: {
        chainProviders: {
          eth: { urls: ['https://eth.example'], chainId: 1 },
          unknown: { urls: ['https://unknown.example'], chainId: 123 },
        },
        pkcOptions: {
          pubsubKuboRpcClientsOptions: ['https://pubsub.example'],
          chainProviders: {
            eth: { urls: ['https://legacy-eth.example'], chainId: 1 },
            unknown: { urls: ['https://legacy-unknown.example'], chainId: 123 },
          },
        },
      },
    };

    const result = JSON.parse(processImportedAccount(JSON.stringify(importedAccount), false, browserWindow));

    expect(result.account.chainProviders).toEqual({
      eth: { urls: ['https://eth.example'], chainId: 1 },
    });
    expect(result.account.pkcOptions.chainProviders).toEqual({
      eth: { urls: ['https://legacy-eth.example'], chainId: 1 },
    });
  });

  it('preserves supported provider overrides when import replaces transport options with platform defaults', () => {
    const importedAccount = {
      account: {
        pkcOptions: {
          pubsubKuboRpcClientsOptions: ['https://pubsub.example'],
          chainProviders: {
            eth: { urls: ['https://custom-eth.example'], chainId: 1 },
            unknown: { urls: ['https://unknown.example'], chainId: 123 },
          },
        },
      },
    };

    const result = JSON.parse(processImportedAccount(JSON.stringify(importedAccount), true));

    expect(result.account.pkcOptions.pkcRpcClientsOptions).toEqual(['ws://localhost:9138']);
    expect(result.account.pkcOptions.chainProviders).toMatchObject({
      eth: { urls: ['https://custom-eth.example'], chainId: 1 },
    });
    expect(Object.keys(result.account.pkcOptions.chainProviders)).toEqual(['eth']);
  });

  it('adds the current router defaults when imported protocol options omit routers', () => {
    const result = JSON.parse(
      processImportedAccount(
        JSON.stringify({
          account: {
            pkcOptions: {
              pubsubKuboRpcClientsOptions: ['https://pubsub.example'],
            },
          },
        }),
        false,
        browserWindow,
      ),
    );

    expect(result.account.pkcOptions.httpRoutersOptions).toEqual(getDefaultWebConfig().httpRoutersOptions);
  });

  it('preserves explicit custom and empty router lists', () => {
    const customRouters = JSON.parse(
      processImportedAccount(
        JSON.stringify({ account: { pkcOptions: { pubsubKuboRpcClientsOptions: ['https://pubsub.example'], httpRoutersOptions: ['https://custom.example'] } } }),
        false,
        browserWindow,
      ),
    );
    const emptyRouters = JSON.parse(
      processImportedAccount(
        JSON.stringify({ account: { pkcOptions: { pubsubKuboRpcClientsOptions: ['https://pubsub.example'], httpRoutersOptions: [] } } }),
        false,
        browserWindow,
      ),
    );

    expect(customRouters.account.pkcOptions.httpRoutersOptions).toEqual(['https://custom.example']);
    expect(emptyRouters.account.pkcOptions.httpRoutersOptions).toEqual([]);
    expect(customRouters.account.pkcOptions.libp2pJsClientsOptions).toEqual([{ key: 'libp2pjs' }]);
    expect(customRouters.account.pkcOptions.pubsubKuboRpcClientsOptions).toBeUndefined();
    expect(shouldUpgradeBrowserPureP2PAccount(customRouters.account, browserWindow)).toBe(false);
  });

  it('preserves an already-modern browser libp2p configuration', () => {
    const result = JSON.parse(
      processImportedAccount(
        JSON.stringify({
          account: {
            pkcOptions: {
              libp2pJsClientsOptions: [{ key: 'libp2pjs', options: { bootstrap: ['custom-peer'] } }],
              httpRoutersOptions: ['https://custom.example'],
              resolveAuthorAddresses: true,
            },
          },
        }),
        false,
        browserWindow,
      ),
    );

    expect(result.account.pkcOptions.libp2pJsClientsOptions).toEqual([{ key: 'libp2pjs', options: { bootstrap: ['custom-peer'] } }]);
    expect(result.account.pkcOptions.resolveAuthorAddresses).toBe(true);
  });

  it('preserves the backup router list when an electron import falls back to platform defaults', () => {
    const result = JSON.parse(
      processImportedAccount(
        JSON.stringify({ account: { pkcOptions: { pubsubKuboRpcClientsOptions: ['https://pubsub.example'], httpRoutersOptions: ['https://custom.example'] } } }),
        true,
      ),
    );

    expect(result.account.pkcOptions.pkcRpcClientsOptions).toEqual(['ws://localhost:9138']);
    expect(result.account.pkcOptions.httpRoutersOptions).toEqual(['https://custom.example']);
  });

  it('keeps a remote rpc endpoint that sits alongside a localhost entry', () => {
    const result = JSON.parse(
      processImportedAccount(
        JSON.stringify({
          account: { pkcOptions: { pkcRpcClientsOptions: ['ws://localhost:9138', 'wss://remote.example'], httpRoutersOptions: ['https://custom.example'] } },
        }),
        false,
        browserWindow,
      ),
    );

    expect(result.account.pkcOptions.pkcRpcClientsOptions).toEqual(['ws://localhost:9138', 'wss://remote.example']);
    expect(result.account.pkcOptions.httpRoutersOptions).toEqual(['https://custom.example']);
  });

  it('falls back to platform defaults when the backup carries a non-object pkcOptions', () => {
    const result = JSON.parse(processImportedAccount(JSON.stringify({ account: { pkcOptions: 'ws://localhost:9138' } }), true));

    expect(result.account.pkcOptions).toEqual(getDefaultElectronConfig());
  });
});

describe('provider defaults on import', () => {
  const gateways = ['https://ipfsgateway.xyz', 'https://gateway.routing.lol', 'https://gateway.routerofbitsocial.xyz'];
  const pubsub = ['https://pubsubprovider.xyz/api/v0', 'https://pubsub.routing.lol/api/v0'];
  const routers = ['https://peers.pleb.bot', 'https://routing.lol', 'https://routerofbitsocial.xyz', 'https://bsotracker.online'];
  const previous = {
    ipfsGatewayUrls: ['https://ipfsgateway.xyz', 'https://gateway.plebpubsub.xyz', 'https://gateway.forumindex.com'],
    pubsubKuboRpcClientsOptions: ['https://pubsubprovider.xyz/api/v0', 'https://plebpubsub.xyz/api/v0', 'https://rannithepleb.com/api/v0'],
    httpRoutersOptions: [
      'https://peers.pleb.bot',
      'https://routing.lol',
      'https://peers.forumindex.com',
      'https://peers.plebpubsub.xyz',
      'https://routerofbitsocial.xyz',
      'https://bsotracker.online',
    ],
  };
  const gatewayWindow = { localStorage: { getItem: () => 'false' } } as unknown as Window;
  const restore = (pkcOptions?: object, electron = false, target = gatewayWindow) =>
    JSON.parse(processImportedAccount(JSON.stringify({ account: { pkcOptions } }), electron, target)).account.pkcOptions;

  it('uses current defaults for missing settings and replaces all three previous lists', () => {
    for (const options of [undefined, previous, { ipfsGatewayUrls: previous.ipfsGatewayUrls }]) {
      expect(restore(options)).toMatchObject({ ipfsGatewayUrls: gateways, pubsubKuboRpcClientsOptions: pubsub, httpRoutersOptions: routers });
    }
  });

  it('recognizes the exact router orders shipped by the app and the old upgrade dialog', () => {
    const [bot, routing, forum, pubsub, router, tracker] = previous.httpRoutersOptions;
    const shipped = [
      [pubsub, routing, bot],
      [routing, bot, pubsub, forum],
      [bot, routing, forum, pubsub],
      [routing, bot, pubsub, forum, router, tracker],
      [pubsub, routing, bot, forum, router, tracker],
    ];
    for (const list of shipped) expect(restore({ httpRoutersOptions: list }).httpRoutersOptions).toEqual(routers);
  });

  it('checks each list independently, even when a custom list contains retired endpoints', () => {
    const custom = [...previous.ipfsGatewayUrls, 'https://mine.example'];
    const options = { ...previous, ipfsGatewayUrls: custom, httpRoutersOptions: previous.httpRoutersOptions.slice(0, 5) };
    const updated = restore(options);
    expect(updated).toMatchObject({ ...options, pubsubKuboRpcClientsOptions: pubsub });
    expect(restore(updated)).toEqual(updated);
  });

  it('preserves explicit empty lists, reordered providers and partial upgrades', () => {
    const empty = { ipfsGatewayUrls: [], pubsubKuboRpcClientsOptions: [], httpRoutersOptions: [] };
    expect(restore(empty)).toMatchObject(empty);
    const custom = {
      httpRoutersOptions: [...previous.httpRoutersOptions].reverse(),
      ipfsGatewayUrls: [],
      pubsubKuboRpcClientsOptions: previous.pubsubKuboRpcClientsOptions.slice(0, 2),
    };
    expect(restore(custom)).toMatchObject(custom);
    expect(restore({ ...previous, httpRoutersOptions: [], pubsubKuboRpcClientsOptions: [] })).toMatchObject({
      httpRoutersOptions: [],
      ipfsGatewayUrls: gateways,
      pubsubKuboRpcClientsOptions: [],
    });
  });

  it.each(['ipfsGatewayUrls', 'pubsubKuboRpcClientsOptions'])('keeps a custom Electron RPC port with an empty %s list', (field) => {
    const options = { pkcRpcClientsOptions: ['ws://localhost:19400'], [field]: [] };
    expect(restore(options, true)).toMatchObject(options);
  });

  it('keeps the configured Electron node when normalizing a version 1 pubsub list', () => {
    const node = { pkcRpcClientsOptions: ['ws://127.0.0.1:19400'], dataPath: '/custom' };
    const backup = { account: { version: 1, pkcOptions: { ...node, pubsubHttpClientsOptions: previous.pubsubKuboRpcClientsOptions } } };
    const result = JSON.parse(processImportedAccount(JSON.stringify(backup), true)).account.pkcOptions;
    expect(result).toMatchObject({ ...node, pubsubKuboRpcClientsOptions: pubsub });
    expect(result).not.toHaveProperty('pubsubHttpClientsOptions');
    expect(restore(result, true)).toEqual(result);
  });

  it('migrates a previous pubsub field before the backup reaches hooks', () => {
    const options = restore({ pubsubHttpClientsOptions: previous.pubsubKuboRpcClientsOptions });
    expect(options.pubsubKuboRpcClientsOptions).toEqual(pubsub);
    expect(options).not.toHaveProperty('pubsubHttpClientsOptions');
  });

  it('migrates explicit old routers after transport selection without enabling gateway mode', () => {
    for (const options of [restore(previous, true), restore(previous, false, browserWindow)]) {
      expect(options.httpRoutersOptions).toEqual(routers);
      expect(options.ipfsGatewayUrls).toBeUndefined();
      expect(options.pubsubKuboRpcClientsOptions).toBeUndefined();
    }
    expect(restore(previous, true).pkcRpcClientsOptions).toEqual(['ws://localhost:9138']);
    expect(restore(previous, false, browserWindow).libp2pJsClientsOptions).toEqual([{ key: 'libp2pjs' }]);
  });
});
