import { expect, it, vi } from 'vitest';
import client from '@bitsocial/bitsocial-react-hooks/dist/lib/pkc-js/index.js';
import './provider-client';

vi.mock('@bitsocial/bitsocial-react-hooks/dist/lib/pkc-js/index.js', () => {
  const protocol = { PKC: Object.assign((options: unknown) => options, { getShortCid: () => 'short' }) };
  return {
    default: protocol,
    setPkcJs: (create: typeof protocol.PKC) => {
      protocol.PKC = create;
    },
  };
});

it('uses current providers for the first connection before saved settings are updated', () => {
  const old = ['https://peers.pleb.bot', 'https://routing.lol', 'https://peers.forumindex.com', 'https://peers.plebpubsub.xyz'];
  const options = { httpRoutersOptions: old, libp2pJsClientsOptions: [{ key: 'libp2pjs' }] };
  const first = client.PKC(options);
  expect(first.httpRoutersOptions).toEqual(['https://peers.pleb.bot', 'https://routing.lol', 'https://routerofbitsocial.xyz', 'https://bsotracker.online']);
  expect(first.ipfsGatewayUrls).toEqual(['https://ipfsgateway.xyz', 'https://gateway.routing.lol', 'https://gateway.routerofbitsocial.xyz']);
  expect(first.pubsubKuboRpcClientsOptions).toBeUndefined();
  expect(options.httpRoutersOptions).toBe(old);
  expect(client.PKC.getShortCid()).toBe('short');
});

it('leaves offline validation and explicit full nodes alone', () => {
  const offline = { ipfsGatewayUrls: [], httpRoutersOptions: [], pubsubKuboRpcClientsOptions: [], noData: true };
  const remote = { pkcRpcClientsOptions: ['wss://node.example'] };
  expect(client.PKC(offline)).toBe(offline);
  expect(client.PKC(remote)).toBe(remote);
});
