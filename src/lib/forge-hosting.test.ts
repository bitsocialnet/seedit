import { getPkcAddressFromPublicKey } from '@bitsocial/bitsocial-react-hooks/dist/lib/pkc-address.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getForgeHttpOrigin,
  getForgeRpcUrl,
  getForgeRpcUrlFor,
  hostCommunityOnForge,
  readCommunityKeyBackup,
  readForgeHosting,
  signWithAccountKey,
  toError,
} from './forge-hosting';
import type { ForgePkc } from './forge-hosting';

// pkc-js signs the record itself (covered by its tests and Forge's real-node check); here only what Seedit hands it matters.
const { createAnchorIpnsRecordMock } = vi.hoisted(() => ({ createAnchorIpnsRecordMock: vi.fn(async () => new Uint8Array([7, 7, 7])) }));
vi.mock('@pkcprotocol/pkc-js', () => ({ default: vi.fn(), createAnchorIpnsRecord: createAnchorIpnsRecordMock }));

// Tests polyfill node:crypto for the browser bundle, so keys come from WebCrypto.
const toBase64 = (bytes: ArrayBuffer | Uint8Array) => Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).toString('base64');

/** A pkc-js style account key: the base64 32-byte ed25519 seed, with its base64 raw public key. */
const pkcAccountKey = async () => {
  const { privateKey, publicKey } = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const seed = new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey)).subarray(-32);
  return { privateKey: toBase64(seed), publicKey: toBase64(await crypto.subtle.exportKey('raw', publicKey)) };
};

describe('forge hosting', () => {
  it('maps the RPC websocket URL to the HTTP origin the signature names', () => {
    expect(getForgeHttpOrigin('ws://127.0.0.1:9876')).toBe('http://127.0.0.1:9876');
    expect(getForgeHttpOrigin('wss://rpc.example.com/')).toBe('https://rpc.example.com');
  });

  it('signs with the account key so its raw public key verifies the message', async () => {
    const account = await pkcAccountKey();
    const { publicKey, signature } = await signWithAccountKey(account.privateKey, 'hello host');
    expect(publicKey).toBe(account.publicKey);
    const key = await crypto.subtle.importKey('raw', Buffer.from(publicKey, 'base64'), { name: 'Ed25519' }, false, ['verify']);
    expect(await crypto.subtle.verify('Ed25519', key, Buffer.from(signature, 'base64'), new TextEncoder().encode('hello host'))).toBe(true);
  });

  it('creates the community under the anchor and hands the host an anchor record it signed for the minter', async () => {
    const anchorSigner = { address: '12D3KooWAnchor', privateKey: (await pkcAccountKey()).privateKey };
    const minterAddress = '12D3KooWMinter';
    const publishAnchorRecord = vi.fn(async () => ({}));
    const start = vi.fn(async () => Promise.reject({ code: -32004, message: 'Conflict' }));
    const community = { address: anchorSigner.address, signer: { address: minterAddress }, publishAnchorRecord, start, delete: vi.fn() };
    const createCommunity = vi.fn(async () => community);
    const pkc = { createCommunity } as unknown as ForgePkc;

    const hosted = await hostCommunityOnForge(pkc, { title: 'Tech', settings: { fetchThumbnailUrls: true, challenges: [] } }, anchorSigner);

    expect(hosted.address).toBe(anchorSigner.address);
    expect(createCommunity).toHaveBeenCalledWith({ title: 'Tech', settings: { fetchThumbnailUrls: false, challenges: [] }, anchor: { publicKey: anchorSigner.address } });
    // A new community's first record is sequence 0: pkc-js refuses prepareAnchorPublish before any record exists.
    expect(createAnchorIpnsRecordMock).toHaveBeenCalledWith({ anchorSigner, minterIpnsName: minterAddress, sequence: 0 });
    expect(publishAnchorRecord).toHaveBeenCalledWith(new Uint8Array([7, 7, 7]));
    expect(community.delete).not.toHaveBeenCalled();
    await expect(hosted.start()).rejects.toThrow('Conflict');
  });

  it('drops the claim and reports a readable error when the host refuses the anchor record', async () => {
    const community = {
      address: '12D3KooWAnchor',
      signer: { address: '12D3KooWMinter' },
      publishAnchorRecord: vi.fn(async () => Promise.reject({ code: -32602, message: 'record is not signed by the anchor' })),
      delete: vi.fn(async () => {}),
    };
    const pkc = { createCommunity: vi.fn(async () => community) } as unknown as ForgePkc;
    await expect(hostCommunityOnForge(pkc, {}, { address: '12D3KooWAnchor', privateKey: (await pkcAccountKey()).privateKey })).rejects.toThrow(
      'record is not signed by the anchor',
    );
    expect(community.delete).toHaveBeenCalledTimes(1);
  });

  it('refuses a community the host does not run', async () => {
    const pkc = { createCommunity: vi.fn(async () => ({ address: '12D3KooWAnchor' })) } as unknown as ForgePkc;
    await expect(hostCommunityOnForge(pkc, {}, { address: '12D3KooWAnchor', privateKey: (await pkcAccountKey()).privateKey })).rejects.toThrow(
      'the community host did not create a community it runs',
    );
  });

  it('reports the cause the host gives with a refused call, not only its error class', () => {
    expect(toError({ code: -32003, message: 'Permission denied', data: { reason: 'Community limit reached (maxCommunities=1)' } }).message).toBe(
      'Community limit reached (maxCommunities=1)',
    );
    expect(toError({ code: -32602, message: 'Invalid params' }).message).toBe('Invalid params');
    expect(toError(new Error('socket closed')).message).toBe('socket closed');
  });

  it('reads an account without hosting data as empty', () => {
    expect(readForgeHosting({})).toEqual({ authKeys: {}, communities: {} });
    expect(readForgeHosting(undefined)).toEqual({ authKeys: {}, communities: {} });
  });

  it('finds the host of a community or profile it still runs for the account', () => {
    const hosted = { forgeRpcUrl: 'wss://host.example', anchorPrivateKey: 'anchor-key', createdAt: 1 };
    const profile = { forgeRpcUrl: 'wss://profile-host.example', address: '12D3KooWOwner', createdAt: 1 };
    const account = { forgeHosting: { authKeys: {}, communities: { '12D3KooWLive': hosted, '12D3KooWGone': { ...hosted, deletedAt: 2 } }, profile } };
    expect(getForgeRpcUrlFor(account, '12D3KooWLive')).toBe('wss://host.example');
    expect(getForgeRpcUrlFor(account, '12D3KooWOwner')).toBe('wss://profile-host.example');
    expect(getForgeRpcUrlFor(account, '12D3KooWGone')).toBeUndefined();
    expect(getForgeRpcUrlFor(account, '12D3KooWOther')).toBeUndefined();
    expect(getForgeRpcUrlFor(account, undefined)).toBeUndefined();
  });
});

it('restores the exact anchor from a standalone or account backup and rejects a different key', async () => {
  const { publicKey, privateKey: anchorPrivateKey } = await pkcAccountKey();
  const address = getPkcAddressFromPublicKey(publicKey);
  const other = await pkcAccountKey();
  const account = { signer: { privateKey: other.privateKey }, forgeHosting: { communities: { [address]: { anchorPrivateKey } } } };
  await expect(readCommunityKeyBackup(address, JSON.stringify({ address, anchorPrivateKey }))).resolves.toBe(anchorPrivateKey);
  await expect(readCommunityKeyBackup(address, JSON.stringify({ account }))).resolves.toBe(anchorPrivateKey);
  await expect(readCommunityKeyBackup(address, JSON.stringify({ address, anchorPrivateKey: other.privateKey }))).rejects.toThrow();
  await expect(readCommunityKeyBackup(address, JSON.stringify({ address: 'other', anchorPrivateKey }))).rejects.toThrow();
  await expect(readCommunityKeyBackup(address, JSON.stringify({ account: { signer: account.signer } }))).rejects.toThrow();
});

describe('getForgeRpcUrl', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ['', 'wss://rpc.bitsocialforge.com'],
    ['ws://127.0.0.1:9876/', 'ws://127.0.0.1:9876'],
    ['off', undefined],
    ['http://host.example', undefined],
  ])('reads %j as %s', (configured, expected) => {
    vi.stubEnv('VITE_FORGE_RPC_URL', configured);
    expect(getForgeRpcUrl()).toBe(expected);
  });
});
