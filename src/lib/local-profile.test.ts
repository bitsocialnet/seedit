import { describe, expect, it, vi } from 'vitest';
import { startLocalProfile } from './local-profile';

const refresh = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/communities/communities-store.js', () => ({
  default: { getState: () => ({ refreshCommunity: refresh }) },
}));
const sign = vi.hoisted(() => vi.fn(async () => new Uint8Array([2, 5])));
vi.mock('@pkcprotocol/pkc-js', () => ({ default: vi.fn(), createAnchorIpnsRecord: sign }));

const address = 'owner-key';
const account = () => ({
  signer: { address, privateKey: 'private-key' },
  author: { displayName: '  Alice  ' },
  pkcOptions: { pkcRpcClientsOptions: ['ws://127.0.0.1:9138'] },
  pkc: { createCommunity: vi.fn() },
});
const profile = () => ({
  started: false,
  address,
  suggested: { uiType: 'author' },
  roles: { [address]: { role: 'owner' } },
  anchor: { publicKey: address },
  anchorRecordSequence: 0,
  signer: { address: 'minter' },
  prepareAnchorPublish: vi.fn().mockRejectedValue({ code: 'ERR_UNABLE_TO_DETERMINE_ANCHOR_SEQUENCE' }),
  publishAnchorRecord: vi.fn(async () => {}),
  start: vi.fn(async () => {}),
});

describe('local BSIP-14 profile', () => {
  it('configures the desktop RPC to serve the owner-only feed and starts it after signing the delegation locally', async () => {
    const owner = account();
    const community = profile();
    owner.pkc.createCommunity.mockResolvedValueOnce({ address }).mockResolvedValueOnce(community);
    await expect(startLocalProfile(owner)).resolves.toEqual(address);
    expect(owner.pkc.createCommunity.mock.calls[1][0]).toEqual({
      title: 'Alice',
      anchor: { publicKey: address },
      roles: { [address]: { role: 'owner' } },
      suggested: { uiType: 'author' },
      settings: {
        disablePubsubChallengeExchange: true,
        fetchThumbnailUrls: false,
        pages: { posts: [{ name: 'new', preloaded: true }], replies: [] },
        challenges: [{ name: 'fail', options: { error: expect.any(String) }, publicOptions: ['error'], exclude: [{ roles: ['owner'] }] }],
      },
    });
    expect(community.prepareAnchorPublish).toHaveBeenCalledOnce();
    expect(sign).toHaveBeenCalledWith({ anchorSigner: owner.signer, minterIpnsName: 'minter', sequence: 0 });
    expect(community.publishAnchorRecord).toHaveBeenCalledWith(new Uint8Array([2, 5]));
    expect(community.start).toHaveBeenCalledAfter(community.publishAnchorRecord);
    expect(refresh).toHaveBeenCalledWith({ publicKey: address }, owner);
  });
  it('restarts an existing stopped profile without replacing its address or delegating again', async () => {
    const owner = account();
    const community = profile();
    owner.pkc.createCommunity.mockResolvedValue(community);
    await startLocalProfile(owner);
    expect(owner.pkc.createCommunity).toHaveBeenCalledExactlyOnceWith({ address });
    expect(community.publishAnchorRecord).not.toHaveBeenCalled();
    expect(community.start).toHaveBeenCalledOnce();
  });
  it('never promotes another community or creates a profile with no owner RPC', async () => {
    const owner = account();
    const community = profile();
    owner.pkc.createCommunity.mockResolvedValue({ ...community, roles: {} });
    await expect(startLocalProfile(owner)).rejects.toThrow();
    expect(community.start).not.toHaveBeenCalled();
    owner.pkcOptions.pkcRpcClientsOptions = [];
    await expect(startLocalProfile(owner)).rejects.toThrow();
    expect(owner.pkc.createCommunity).toHaveBeenCalledOnce();
  });

  it('uses the sequence found by the personal node before the profile lookup in the UI finishes', async () => {
    const owner = account();
    const imported = profile();
    imported.prepareAnchorPublish.mockResolvedValue({ nextSequence: '42', hasPersistedAnchorRecord: false });
    owner.pkc.createCommunity.mockResolvedValueOnce({ address }).mockResolvedValueOnce(imported);
    await startLocalProfile(owner);
    expect(sign).toHaveBeenLastCalledWith({ anchorSigner: owner.signer, minterIpnsName: 'minter', sequence: '42' });
    expect(imported.start).toHaveBeenCalledAfter(imported.publishAnchorRecord);
  });

  it('rotates a profile already hosted elsewhere using the next known sequence', async () => {
    const owner = account();
    const rotated = { ...profile(), prepareAnchorPublish: vi.fn(async () => ({ nextSequence: '57' })) };
    owner.pkc.createCommunity.mockResolvedValueOnce({ address }).mockResolvedValueOnce(rotated);
    await startLocalProfile(owner, true);
    expect(sign).toHaveBeenLastCalledWith({ anchorSigner: owner.signer, minterIpnsName: 'minter', sequence: '57' });
    expect(rotated.start).toHaveBeenCalledAfter(rotated.publishAnchorRecord);
  });
  it('refuses a sequence-zero fallback for a moved profile when the old record cannot be resolved', async () => {
    const owner = account();
    const rotated = { ...profile(), prepareAnchorPublish: vi.fn().mockRejectedValue(new Error('offline')), delete: vi.fn(async () => {}) };
    owner.pkc.createCommunity.mockResolvedValueOnce({ address }).mockResolvedValueOnce(rotated);
    await expect(startLocalProfile(owner, true)).rejects.toThrow('offline');
    expect(rotated.publishAnchorRecord).not.toHaveBeenCalled();
    expect(rotated.start).not.toHaveBeenCalled();
  });
});
