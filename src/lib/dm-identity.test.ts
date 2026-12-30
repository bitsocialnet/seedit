import { getPkcAddressFromPublicKey } from '@bitsocial/bitsocial-react-hooks/dist/lib/pkc-address.js';
import accountsStore from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDmIdentity, isDmBlocked, isSelectedDmAccount, readDmIdentity, watchDmIdentity } from './dm-identity';
import type { DmRoute } from './dm-types';

const mocks = vi.hoisted(() => ({
  selected: vi.fn(),
  connect: vi.fn(),
  verifyRoute: vi.fn((route: DmRoute, author: string) => {
    if (route.author !== author || !route.signature) throw new Error('invalid signature');
    return route;
  }),
  signAnchor: vi.fn(async () => new Uint8Array([5])),
}));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-database.js', () => ({
  default: { accountsMetadataDatabase: { getItem: mocks.selected } },
}));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js', async () => {
  const { createStore } = await import('zustand/vanilla');
  return { default: createStore(() => ({ activeAccountId: undefined, accounts: {} })) };
});
vi.mock('@pkcprotocol/pkc-js', () => ({ default: vi.fn(), createAnchorIpnsRecord: mocks.signAnchor }));
vi.mock('./forge-hosting', async (original) => ({ ...(await original<typeof import('./forge-hosting')>()), connectToForge: mocks.connect }));
vi.mock('./dm-sdk', () => ({ loadDmSdk: async () => ({ verifyRoute: mocks.verifyRoute }) }));
vi.mock('../constants/native-dms', () => ({ NATIVE_DMS_ENABLED: true, DM_MAILBOX_ORIGINS: ['https://mail.example'] }));

const author = '12D3KooW' + 'A'.repeat(44);
const peer = '12D3KooW' + 'B'.repeat(44);
const origin = 'https://mail.example';
const local = 'ws://127.0.0.1:9138';
const node = 'wss://profiles.example';
const route = (owner = author): DmRoute => {
  const notBefore = Math.floor(Date.now() / 1000) - 30;
  return { version: 1, author: owner, origin, sequence: 1, device: 'A'.repeat(43), notBefore, expires: notBefore + 14 * 86400, enabled: true, signature: 'first' };
};
const publicFields = (owner: string, grant?: DmRoute) => ({
  anchor: { publicKey: owner },
  roles: { [owner]: { role: 'owner' } },
  suggested: { uiType: 'author', avatarUrl: 'avatar', ...(grant && { bitsocialChat: grant }) },
});
const publicRecord = (owner: string, grant?: DmRoute) => ({
  address: owner,
  raw: { communityIpfs: { updatedAt: 123, ...publicFields(owner, grant) } },
  // These local fields must never participate in discovery.
  suggested: { uiType: 'author', bitsocialChat: { signature: 'unverified' } },
  signer: { privateKey: 'minter-only' },
});
const profile = (grant?: DmRoute) => ({
  address: author,
  ...publicFields(author, grant),
  signer: { address: 'minter' },
  started: true,
  start: vi.fn(async () => {}),
  delete: vi.fn(async () => {}),
  edit: vi.fn(async () => {}),
  prepareAnchorPublish: vi.fn().mockRejectedValue({ code: 'ERR_UNABLE_TO_DETERMINE_ANCHOR_SEQUENCE' }),
  publishAnchorRecord: vi.fn(async () => {}),
});
const activate = (overrides = {}) => {
  const pkc = { createCommunity: vi.fn(), getCommunity: vi.fn(), destroy: vi.fn() };
  const account = {
    id: 'alice',
    signer: { type: 'ed25519', address: author, privateKey: 'owner-only' },
    pkcOptions: { pkcRpcClientsOptions: [local] },
    pkc,
    ...overrides,
  };
  accountsStore.setState({ activeAccountId: account.id, accounts: { alice: account } });
  return { pkc, account, adapter: createDmIdentity({ id: account.id, author: account.signer.address }) };
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.selected.mockResolvedValue('alice');
  vi.stubGlobal('navigator', { locks: { request: (_name: string, callback: () => Promise<void>) => callback() } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Seedit identity for native DMs', () => {
  it('uses the shared account selection even if this tab still has a different signer loaded', async () => {
    activate();
    mocks.selected.mockResolvedValueOnce('bob').mockResolvedValueOnce(null).mockResolvedValueOnce('alice');
    expect(await isSelectedDmAccount('alice')).toBe(false);
    expect(await isSelectedDmAccount('alice')).toBe(false);
    expect(await isSelectedDmAccount('alice')).toBe(true);
    expect(mocks.selected).toHaveBeenCalledWith('activeAccountId');
  });

  it('uses the active signer, follows block and session changes and excludes signed-out profiles and browsing guests', () => {
    const { account, adapter } = activate({ author: { address: 'display.eth' } });
    expect(readDmIdentity()).toEqual({ id: account.id, author });
    const onChange = vi.fn();
    const stop = watchDmIdentity(onChange);
    accountsStore.setState({ accounts: { alice: { ...account, blockedAddresses: { [peer]: true } } } });
    expect(isDmBlocked(peer)).toBe(true);
    expect(onChange).toHaveBeenCalledOnce();
    accountsStore.setState({ activeAccountId: undefined });
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(adapter.currentAuthor()).toBe('');
    stop();
    activate({ forgeHosting: { profile: { address: author, forgeRpcUrl: node } } });
    expect(readDmIdentity()).toBeUndefined();
    activate({ forgeHosting: { browsingGuest: true } });
    expect(readDmIdentity()).toBeUndefined();
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('signs real M1 route and device bytes only for the active Ed25519 author and approved origins', async () => {
    const key = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const privateKey = Buffer.from(await crypto.subtle.exportKey('pkcs8', key.privateKey))
      .subarray(-32)
      .toString('base64');
    const address = getPkcAddressFromPublicKey(Buffer.from(await crypto.subtle.exportKey('raw', key.publicKey)).toString('base64'));
    const { adapter } = activate({ signer: { address, type: 'ed25519', privateKey } });
    const { notBefore, expires, device } = route(address);
    const routeBytes = JSON.stringify(['bitsocial-chat/m1/route', 1, address, origin, 1, device, notBefore, expires, true]);
    const packageBytes = ['bitsocial-chat/m1/device/v2', address, 1, notBefore, expires, 'YWJj'].join('\n');
    const encode = (text: string) => new TextEncoder().encode(text);
    for (const text of [routeBytes, packageBytes]) {
      const signature = await adapter.sign(encode(text));
      expect(await crypto.subtle.verify('Ed25519', key.publicKey, signature, encode(text))).toBe(true);
    }
    for (const text of [
      'host challenge',
      routeBytes + ' ',
      routeBytes.replace(origin, 'https://unknown.example'),
      routeBytes.replace(address, peer),
      packageBytes.replace('v2', 'v1'),
      packageBytes.replace(address, peer),
      packageBytes.replace(String(expires), String(expires + 1)),
      packageBytes + '\n',
    ])
      await expect(adapter.sign(encode(text))).rejects.toThrow('invalid-grant');
    const wrong = activate({ signer: { address: peer, type: 'ed25519', privateKey } });
    await expect(wrong.adapter.sign(encode(packageBytes.replace(address, peer)))).rejects.toThrow('invalid-grant');
  });

  it('exposes only the verified record and distinguishes no extension, no profile, stale data and transport failure', async () => {
    const { adapter, pkc } = activate();
    pkc.getCommunity.mockResolvedValueOnce(publicRecord(peer));
    await expect(adapter.lookup(peer)).resolves.toEqual({ address: peer, ...publicFields(peer) });
    expect(pkc.getCommunity).toHaveBeenCalledWith({ publicKey: peer, abortSignal: expect.anything() });
    const missing = publicRecord(peer);
    missing.raw.communityIpfs.suggested.uiType = 'board';
    pkc.getCommunity.mockResolvedValueOnce(missing).mockResolvedValueOnce(publicRecord(author)).mockRejectedValueOnce(new Error('private rpc address'));
    await expect(adapter.lookup(peer)).rejects.toThrow('missing-profile');
    await expect(adapter.lookup(peer)).rejects.toThrow('wrong-profile');
    await expect(adapter.lookup(peer)).rejects.toThrow('profile-unavailable');
    const blocked = activate({ blockedAddresses: { [peer]: true } });
    await expect(blocked.adapter.lookup(peer)).rejects.toThrow('blocked');
    expect(blocked.pkc.getCommunity).not.toHaveBeenCalled();
  });

  it('rejects a late result even when the previous account becomes active again before the RPC resolves', async () => {
    const { pkc, adapter } = activate();
    pkc.getCommunity.mockResolvedValue(publicRecord(peer));
    const lookup = adapter.lookup(peer);
    accountsStore.setState({ activeAccountId: undefined });
    accountsStore.setState({ activeAccountId: 'alice' });
    await expect(lookup).rejects.toThrow('account-changed');
  });
});

describe('DM profile publication', () => {
  it.each(['lock', 'lookup'])('does not edit a profile after an older tab changes the saved account during %s', async (step) => {
    const { adapter, pkc } = activate();
    const grant = route();
    const owned = profile();
    vi.stubGlobal('navigator', {
      locks: {
        request: async (_name: string, callback: () => Promise<void>) => {
          if (step === 'lock') mocks.selected.mockResolvedValue('bob');
          await callback();
        },
      },
    });
    pkc.createCommunity.mockImplementationOnce(async () => {
      if (step === 'lookup') mocks.selected.mockResolvedValue('bob');
      return owned;
    });
    pkc.getCommunity.mockResolvedValue(publicRecord(author, grant));
    await expect(adapter.publish(grant)).rejects.toThrow('account-changed');
    expect(owned.edit).not.toHaveBeenCalled();
    expect(pkc.createCommunity).toHaveBeenCalledTimes(step === 'lock' ? 0 : 1);
  });

  it('discards an unpublished local claim when shared selection changes during anchor signing', async () => {
    const { adapter, pkc } = activate();
    const grant = route();
    const claim = profile(grant);
    pkc.createCommunity.mockResolvedValueOnce({ address: author }).mockResolvedValueOnce(claim);
    pkc.getCommunity.mockResolvedValue(publicRecord(author, grant));
    mocks.signAnchor.mockImplementationOnce(async () => {
      mocks.selected.mockResolvedValue('bob');
      return new Uint8Array([5]);
    });
    await expect(adapter.publish(grant)).rejects.toThrow();
    expect(claim.publishAnchorRecord).not.toHaveBeenCalled();
    expect(claim.start).not.toHaveBeenCalled();
    expect(claim.delete).toHaveBeenCalledOnce();
  });

  it('does not publish an in-flight delegation after another tab ends the session', async () => {
    const { pkc, account } = activate();
    let active = true;
    const adapter = createDmIdentity({ id: account.id, author }, () => active);
    const grant = route();
    const claim = profile(grant);
    pkc.createCommunity.mockResolvedValueOnce({ address: author }).mockResolvedValueOnce(claim);
    pkc.getCommunity.mockResolvedValue(publicRecord(author, grant));
    mocks.signAnchor.mockImplementationOnce(async () => {
      active = false;
      return new Uint8Array([5]);
    });
    await expect(adapter.publish(grant)).rejects.toThrow('account-changed');
    expect(claim.publishAnchorRecord).not.toHaveBeenCalled();
    expect(claim.delete).toHaveBeenCalledOnce();
  });

  it('checks a writable profile before enrollment, refusing a second device or an unowned destination without publishing', async () => {
    const remote = activate({ pkcOptions: { pkcRpcClientsOptions: [node] } });
    remote.pkc.createCommunity.mockResolvedValue({ address: author });
    await expect(remote.adapter.checkProfile()).rejects.toThrow('profile-required');
    const detached = activate({ pkcOptions: {} });
    await expect(detached.adapter.checkProfile()).rejects.toThrow('profile-required');
    const { adapter, pkc } = activate();
    pkc.createCommunity.mockResolvedValueOnce({ address: author }).mockResolvedValueOnce(profile()).mockResolvedValueOnce(profile(route()));
    await adapter.checkProfile();
    await adapter.checkProfile();
    await expect(adapter.checkProfile()).rejects.toThrow('device-changed');
    expect(mocks.signAnchor).not.toHaveBeenCalled();
    expect(pkc.getCommunity).not.toHaveBeenCalled();
  });

  it('creates a new owner-only profile on an explicit local Full node, signs locally and confirms the published route', async () => {
    const { adapter, pkc } = activate();
    const grant = route();
    const claim = profile(grant);
    pkc.createCommunity.mockResolvedValueOnce({ address: author }).mockResolvedValueOnce(claim);
    pkc.getCommunity.mockResolvedValue(publicRecord(author, grant));
    await adapter.publish(grant);
    expect(pkc.createCommunity.mock.calls[1][0]).toMatchObject({
      anchor: { publicKey: author },
      roles: { [author]: { role: 'owner' } },
      suggested: { uiType: 'author', bitsocialChat: grant },
      settings: { disablePubsubChallengeExchange: true, fetchThumbnailUrls: false },
    });
    expect(JSON.stringify(pkc.createCommunity.mock.calls)).not.toContain('owner-only');
    expect(mocks.signAnchor).toHaveBeenCalledWith({ anchorSigner: { address: author, privateKey: 'owner-only' }, minterIpnsName: 'minter', sequence: 0 });
    expect(claim.start).toHaveBeenCalledAfter(claim.publishAnchorRecord);
    expect(pkc.getCommunity).toHaveBeenCalledAfter(claim.start);
    expect(pkc.destroy).not.toHaveBeenCalled();
  });

  it('retries a failed first start of its own unpublished local profile without a second delegation', async () => {
    const { adapter, pkc } = activate();
    const grant = route();
    const claim = { ...profile(grant), started: false };
    claim.start.mockRejectedValueOnce(new Error('node restarting'));
    pkc.createCommunity.mockResolvedValueOnce({ address: author }).mockResolvedValue(claim);
    pkc.getCommunity.mockResolvedValue(publicRecord(author, grant));
    await expect(adapter.publish(grant)).rejects.toThrow('profile-unavailable');
    expect(claim.publishAnchorRecord).toHaveBeenCalledOnce();
    claim.prepareAnchorPublish.mockResolvedValue({ hasPersistedAnchorRecord: true, currentAnchorRecordSequence: '0', nextSequence: '5' });
    await adapter.publish(grant);
    expect(claim.start).toHaveBeenCalledTimes(2);
    expect(mocks.signAnchor).toHaveBeenCalledOnce();
    expect(claim.edit).not.toHaveBeenCalled();
    expect(pkc.getCommunity).toHaveBeenCalledAfter(claim.start);
  });

  it.each(['remote', 'published', 'other-route', 'unsigned', 'moved', 'switch'])('does not start a stopped profile on an unsafe retry (%s)', async (reason) => {
    const { adapter, pkc } = activate(reason === 'remote' ? { pkcOptions: { pkcRpcClientsOptions: [node] } } : {});
    const grant = route();
    const claim = {
      ...profile(reason === 'other-route' ? { ...grant, signature: 'another' } : grant),
      started: false,
      updatedAt: reason === 'published' ? 100 : undefined,
    };
    claim.prepareAnchorPublish.mockImplementation(async () => {
      if (reason === 'switch') mocks.selected.mockResolvedValue('bob');
      return { hasPersistedAnchorRecord: reason !== 'unsigned', currentAnchorRecordSequence: reason === 'moved' ? '5' : '0' };
    });
    pkc.createCommunity.mockResolvedValue(claim);
    await expect(adapter.publish(grant)).rejects.toThrow(reason === 'switch' ? 'account-changed' : 'profile-required');
    expect(claim.start).not.toHaveBeenCalled();
    expect(claim.edit).not.toHaveBeenCalled();
    expect(mocks.signAnchor).not.toHaveBeenCalled();
  });

  it('never creates on an arbitrary RPC, rotates a published anchor, or signs a claim after an account switch', async () => {
    const remote = activate({ pkcOptions: { pkcRpcClientsOptions: [node] } });
    remote.pkc.createCommunity.mockResolvedValue({ address: author });
    await expect(remote.adapter.publish(route())).rejects.toThrow('profile-required');
    expect(remote.pkc.createCommunity).toHaveBeenCalledTimes(1);
    for (const changed of [false, true]) {
      const { adapter, pkc } = activate();
      const claim = profile();
      claim.prepareAnchorPublish.mockImplementation(async () => {
        if (changed) accountsStore.setState({ activeAccountId: undefined });
        return { nextSequence: changed ? '0' : '5' };
      });
      pkc.createCommunity.mockResolvedValueOnce({ address: author }).mockResolvedValueOnce(claim);
      await expect(adapter.publish(route())).rejects.toThrow(changed ? 'account-changed' : 'profile-unavailable');
      expect(claim.publishAnchorRecord).not.toHaveBeenCalled();
      expect(claim.delete).toHaveBeenCalledOnce();
    }
    expect(mocks.signAnchor).not.toHaveBeenCalled();
  });

  it('edits only the extension on an authenticated Forge profile, then waits for that exact public signature', async () => {
    vi.useFakeTimers();
    const forgeHosting = { profile: { address: author, forgeRpcUrl: node }, signedIn: { service: { node } }, authKeys: { [node]: 'session' } };
    const { adapter, pkc } = activate({ forgeHosting });
    const before = route();
    const grant = { ...before, sequence: 2, signature: 'revocation', enabled: false };
    const owned = profile(before);
    const hosted = { createCommunity: vi.fn(async () => owned), destroy: vi.fn(async () => {}) };
    mocks.connect.mockResolvedValue({ pkc: hosted });
    pkc.getCommunity.mockResolvedValueOnce(publicRecord(author, before)).mockResolvedValueOnce(publicRecord(author, grant));
    const action = adapter.publish(grant);
    await vi.advanceTimersByTimeAsync(500);
    await action;
    expect(mocks.connect).toHaveBeenCalledWith(node, 'session');
    expect(owned.edit).toHaveBeenCalledExactlyOnceWith({ suggested: { uiType: 'author', avatarUrl: 'avatar', bitsocialChat: grant } });
    expect(hosted.destroy).toHaveBeenCalledOnce();
    expect(pkc.getCommunity).toHaveBeenCalledTimes(2);
    expect(mocks.verifyRoute).toHaveBeenLastCalledWith(grant, author, undefined, true);
    expect(pkc.destroy).not.toHaveBeenCalled();
  });

  it('refuses another owner, an unknown origin, invalid grant, conflicting device or older generation', async () => {
    const { adapter, pkc } = activate();
    const before = route();
    const owned = profile(before);
    pkc.createCommunity.mockResolvedValue(owned);
    await expect(adapter.publish(route(peer))).rejects.toThrow();
    await expect(adapter.publish({ ...before, origin: 'https://unknown.example' })).rejects.toThrow('untrusted-host');
    await expect(adapter.publish({ ...before, signature: '' })).rejects.toThrow();
    expect(pkc.createCommunity).not.toHaveBeenCalled();
    await expect(adapter.publish({ ...before, signature: 'conflict' })).rejects.toThrow('device-changed');
    pkc.createCommunity.mockResolvedValue(profile({ ...before, sequence: 2, signature: 'later' }));
    await expect(adapter.publish(before)).rejects.toThrow('device-changed');
    pkc.createCommunity.mockResolvedValue({ ...owned, roles: { [peer]: { role: 'owner' } } });
    await expect(adapter.publish(before)).rejects.toThrow('profile-required');
    expect(owned.edit).not.toHaveBeenCalled();
    expect(mocks.signAnchor).not.toHaveBeenCalled();
  });
});
