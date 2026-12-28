// @vitest-environment jsdom

import { EventEmitter } from 'node:events';
import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  account: {
    id: 'account-1',
    signer: { privateKey: 'account-key' },
    forgeHosting: { authKeys: { 'wss://host.example': 'saved-key' }, communities: {} },
  } as Record<string, unknown>,
  activeAccountId: 'account-1',
  readKey: vi.fn(),
  connectToForge: vi.fn(),
  setAccount: vi.fn(async (account: Record<string, unknown>) => {
    testState.account = account;
  }),
  destroy: vi.fn(),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useAccount: () => testState.account, setAccount: testState.setAccount }));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js', () => ({
  default: { getState: () => ({ activeAccountId: testState.activeAccountId, accounts: { [testState.account.id as string]: testState.account } }) },
}));
vi.mock('@pkcprotocol/pkc-js', () => ({ default: vi.fn(), createAnchorIpnsRecord: vi.fn(async () => new Uint8Array([7])) }));
vi.mock('../lib/forge-hosting', async () => ({
  ...(await vi.importActual<typeof import('../lib/forge-hosting')>('../lib/forge-hosting')),
  getForgeRpcUrl: () => 'wss://host.example',
  readCommunityKeyBackup: testState.readKey,
  connectToForge: testState.connectToForge,
}));

import { createAnchorIpnsRecord } from '@pkcprotocol/pkc-js';
import { restoreCommunityKey, useForgeCommunity, useForgeHosting, useForgeProfile } from './use-forge-hosting';

let root: Root;
let container: HTMLDivElement;
let latest: ReturnType<typeof useForgeHosting>;

const Probe = ({ enabled }: { enabled: boolean }) => {
  latest = useForgeHosting(enabled);
  return null;
};

const render = async (enabled: boolean) => {
  await act(async () => {
    root.render(createElement(Probe, { enabled }));
  });
};

describe('restoreCommunityKey', () => {
  const file = { text: async () => 'backup' } as File;
  const hosted = { forgeRpcUrl: 'wss://host.example' };

  beforeEach(() => {
    testState.setAccount.mockClear();
    testState.activeAccountId = 'account-1';
    testState.readKey.mockResolvedValue('verified-key');
    testState.account.forgeHosting = { authKeys: { 'wss://host.example': 'saved-key' }, communities: { board: hosted } };
  });

  it('fills in the verified key without replacing credentials or overwriting a key', async () => {
    await restoreCommunityKey('account-1', 'board', file);
    expect(testState.readKey).toHaveBeenCalledWith('board', 'backup');
    expect(testState.account.forgeHosting).toEqual({
      authKeys: { 'wss://host.example': 'saved-key' },
      communities: { board: { ...hosted, anchorPrivateKey: 'verified-key' } },
    });
    await expect(restoreCommunityKey('account-1', 'board', file)).rejects.toThrow('changed');
    expect(testState.setAccount).toHaveBeenCalledTimes(1);
  });

  it('discards a key when the account changed during validation', async () => {
    testState.readKey.mockImplementationOnce(async () => {
      testState.activeAccountId = 'account-2';
      return 'verified-key';
    });
    await expect(restoreCommunityKey('account-1', 'board', file)).rejects.toThrow('changed');
    expect(testState.setAccount).not.toHaveBeenCalled();
    testState.activeAccountId = 'account-1';
  });
});

describe('useForgeHosting', () => {
  beforeEach(() => {
    testState.connectToForge.mockReset();
    testState.destroy.mockReset();
    testState.account.forgeHosting = { authKeys: { 'wss://host.example': 'saved-key' }, communities: {} };
    testState.destroy.mockResolvedValue(undefined);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('stays off and connects to nothing unless enabled', async () => {
    await render(false);
    expect(latest.state).toEqual({ status: 'off' });
    expect(testState.connectToForge).not.toHaveBeenCalled();
  });

  it('connects on mount with the saved credential and closes the client on unmount', async () => {
    let finish: (connection: unknown) => void = () => {};
    testState.connectToForge.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await render(true);
    expect(latest.state).toEqual({ status: 'connecting' });
    expect(testState.connectToForge).toHaveBeenCalledWith('wss://host.example', 'saved-key');

    await act(async () => finish({ pkc: { destroy: testState.destroy }, challenges: { spam: {} } }));
    expect(latest.state).toEqual({ status: 'connected', challenges: { spam: {} } });

    act(() => root.unmount());
    expect(testState.destroy).toHaveBeenCalledTimes(1);
    root = createRoot(container);
  });

  it('uses the explicit RPC client for a delegated community and saves only its new anchor key locally', async () => {
    const anchor = { address: 'local-board', privateKey: 'private-anchor' };
    const pkc = {
      createSigner: vi.fn(async () => anchor),
      createCommunity: vi.fn(async () => ({ address: anchor.address, signer: { address: 'minter' }, publishAnchorRecord: vi.fn(async () => {}) })),
    };
    testState.account.pkc = pkc;
    testState.account.pkcOptions = { pkcRpcClientsOptions: ['wss://own.example/owner-key'] };
    try {
      await render(false);
      await latest.createCommunity({ title: 'Here' }, true);
      expect(testState.connectToForge).not.toHaveBeenCalled();
      expect(pkc.createCommunity).toHaveBeenCalledWith({ title: 'Here', settings: { fetchThumbnailUrls: false }, anchor: { publicKey: anchor.address } });
      expect(testState.account.forgeHosting).toMatchObject({ communities: { 'local-board': { anchorPrivateKey: anchor.privateKey } } });
      expect(JSON.stringify(testState.account.forgeHosting)).not.toContain('owner-key');
    } finally {
      delete testState.account.pkc;
      delete testState.account.pkcOptions;
    }
  });

  it('reports why it could not connect', async () => {
    testState.connectToForge.mockRejectedValue(new Error('host down'));
    await render(true);
    expect(latest.state).toEqual({ status: 'failed', error: 'host down' });
  });

  it('never asks the host for a credential of its own: a signed-out account does not connect', async () => {
    testState.account.forgeHosting = { authKeys: {}, communities: {} };
    await render(true);
    expect(latest.state).toEqual({ status: 'failed', error: 'log in to use the community host' });
    expect(testState.connectToForge).not.toHaveBeenCalled();
  });
});

describe('useForgeCommunity', () => {
  let board: ReturnType<typeof useForgeCommunity>;
  const BoardProbe = ({ address }: { address: string }) => {
    board = useForgeCommunity(address);
    return null;
  };
  const renderBoard = async (address: string) => {
    await act(async () => {
      root.render(createElement(BoardProbe, { address }));
    });
  };

  beforeEach(() => {
    testState.connectToForge.mockReset();
    testState.destroy.mockReset();
    testState.destroy.mockResolvedValue(undefined);
    testState.account.forgeHosting = {
      authKeys: { 'wss://host.example': 'saved-key' },
      communities: { '12D3KooWBoard': { forgeRpcUrl: 'wss://host.example', anchorPrivateKey: 'anchor-key', createdAt: 1 } },
    };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('stays off for a community the account does not host there', async () => {
    await renderBoard('12D3KooWOther');
    expect(board.state).toEqual({ status: 'off' });
    expect(testState.connectToForge).not.toHaveBeenCalled();
  });

  it('opens the community on its host, edits it there, and closes the client on unmount', async () => {
    const hosted = {
      address: '12D3KooWBoard',
      title: 'Tech',
      settings: { challenges: [] as unknown[] },
      clients: { circular: undefined as unknown },
      edit: vi.fn(async (edit: { settings: { challenges: unknown[] } }) => {
        hosted.settings = edit.settings;
      }),
    };
    hosted.clients.circular = hosted;
    const createCommunity = vi.fn().mockResolvedValue(hosted);
    testState.connectToForge.mockResolvedValue({ pkc: { createCommunity, destroy: testState.destroy }, challenges: { spam: {} } });
    await renderBoard('12D3KooWBoard');

    expect(testState.connectToForge).toHaveBeenCalledWith('wss://host.example', 'saved-key');
    expect(createCommunity).toHaveBeenCalledWith({ address: '12D3KooWBoard' });
    expect(board.state).toEqual({ status: 'connected', community: { address: '12D3KooWBoard', title: 'Tech', settings: { challenges: [] } }, challenges: { spam: {} } });

    const challenges = [{ name: '@bitsocial/spam-blocker-challenge' }];
    await act(async () => void (await board.edit({ settings: { challenges } })));
    expect(hosted.edit).toHaveBeenCalledWith({ settings: { challenges } });
    expect(board.state).toMatchObject({ status: 'connected', community: { settings: { challenges } } });

    act(() => root.unmount());
    expect(testState.destroy).toHaveBeenCalledTimes(1);
    root = createRoot(container);
  });

  it('reports a community the host could not open', async () => {
    testState.connectToForge.mockResolvedValue({
      pkc: { createCommunity: vi.fn().mockRejectedValue({ message: 'not your community' }), destroy: testState.destroy },
      challenges: {},
    });
    await renderBoard('12D3KooWBoard');
    expect(board.state).toEqual({ status: 'failed', error: 'not your community' });
  });

  it('deletes the community from its host and marks it deleted, keeping its anchor key', async () => {
    const hosted = { address: '12D3KooWBoard', delete: vi.fn(async () => {}) };
    testState.connectToForge.mockResolvedValue({ pkc: { createCommunity: vi.fn().mockResolvedValue(hosted), destroy: testState.destroy }, challenges: {} });
    await renderBoard('12D3KooWBoard');

    await act(async () => board.remove());
    expect(hosted.delete).toHaveBeenCalledOnce();
    const communities = (testState.account.forgeHosting as { communities: Record<string, Record<string, unknown>> }).communities;
    expect(communities['12D3KooWBoard']).toMatchObject({ anchorPrivateKey: 'anchor-key', deletedAt: expect.any(Number) });
  });

  it('opens the account profile on its host, and forgets the profile once deleted', async () => {
    testState.account.forgeHosting = {
      authKeys: { 'wss://host.example': 'saved-key' },
      communities: {},
      profile: { forgeRpcUrl: 'wss://host.example', address: '12D3KooWOwner', createdAt: 1 },
    };
    const hosted = { address: '12D3KooWOwner', delete: vi.fn(async () => {}) };
    const createCommunity = vi.fn().mockResolvedValue(hosted);
    testState.connectToForge.mockResolvedValue({ pkc: { createCommunity, destroy: testState.destroy }, challenges: {} });
    await renderBoard('12D3KooWOwner');
    expect(createCommunity).toHaveBeenCalledWith({ address: '12D3KooWOwner' });

    await act(async () => board.remove());
    expect(testState.account.forgeHosting).toEqual({ authKeys: { 'wss://host.example': 'saved-key' }, communities: {} });
  });
});

describe('useForgeHosting createCommunity', () => {
  let latestHosting: ReturnType<typeof useForgeHosting>;
  const HostingProbe = () => {
    latestHosting = useForgeHosting(true);
    return null;
  };

  beforeEach(() => {
    testState.connectToForge.mockReset();
    testState.account.forgeHosting = { authKeys: { 'wss://host.example': 'saved-key' }, communities: {} };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it.each(['limit', 'offline', 'removed', 'unknown'] as const)('records only confirmed claim failures as inactive (%s)', async (outcome) => {
    const anchorSigner = { address: '12D3KooWAnchor', privateKey: 'anchor-private-key' };
    const createCommunity = async () => {
      if (outcome === 'limit') throw { message: 'denied', data: { requiredPermission: 'maxCommunities' } };
      if (outcome === 'offline') throw new Error('no response');
      return {
        address: anchorSigner.address,
        signer: { address: '12D3KooWMinter' },
        publishAnchorRecord: vi.fn().mockRejectedValue(new Error('publication interrupted')),
        delete: outcome === 'removed' ? vi.fn().mockResolvedValue(undefined) : vi.fn().mockRejectedValue(new Error('no response')),
      };
    };
    testState.connectToForge.mockResolvedValue({
      pkc: { createSigner: async () => anchorSigner, createCommunity, destroy: vi.fn().mockResolvedValue(undefined) },
      challenges: {},
    });
    await act(async () => root.render(createElement(HostingProbe)));
    await expect(latestHosting.createCommunity({ title: 'New' })).rejects.toThrow();
    const hosted = (testState.account.forgeHosting as { communities: Record<string, { anchorPrivateKey: string; deletedAt?: number }> }).communities[
      anchorSigner.address
    ];
    if (outcome === 'limit') expect(hosted).toBeUndefined();
    else {
      expect(hosted?.anchorPrivateKey).toBe(anchorSigner.privateKey);
      expect(Boolean(hosted?.deletedAt)).toBe(outcome === 'removed');
    }
  });

  it('saves the new anchor key in the account before the host sees the community', async () => {
    const anchorSigner = { address: '12D3KooWAnchor', privateKey: 'anchor-private-key' };
    const createCommunity = vi.fn(async () => {
      // the key that owns the address is already saved when the host is asked
      expect((testState.account.forgeHosting as { communities: Record<string, unknown> }).communities['12D3KooWAnchor']).toMatchObject({
        forgeRpcUrl: 'wss://host.example',
        anchorPrivateKey: 'anchor-private-key',
      });
      return { address: '12D3KooWAnchor', signer: { address: '12D3KooWMinter' }, publishAnchorRecord: vi.fn(async () => ({})), start: vi.fn(), delete: vi.fn() };
    });
    testState.connectToForge.mockResolvedValue({
      pkc: { createSigner: vi.fn(async () => anchorSigner), createCommunity, destroy: vi.fn().mockResolvedValue(undefined) },
      challenges: {},
    });
    await act(async () => {
      root.render(createElement(HostingProbe));
    });

    const created = await latestHosting.createCommunity({ title: 'New' });
    expect(created.address).toBe('12D3KooWAnchor');
    expect(createCommunity).toHaveBeenCalledOnce();
  });
});

describe('useForgeProfile', () => {
  let forgeProfile: ReturnType<typeof useForgeProfile>;
  const ProfileProbe = () => {
    forgeProfile = useForgeProfile();
    return null;
  };

  beforeEach(() => {
    testState.connectToForge.mockReset();
    testState.destroy.mockReset();
    testState.destroy.mockResolvedValue(undefined);
    vi.mocked(createAnchorIpnsRecord).mockClear();
    testState.account.signer = { address: '12D3KooWOwner', privateKey: 'account-key' };
    testState.account.forgeHosting = { authKeys: { 'wss://host.example': 'saved-key' }, communities: {} };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const host = 'wss://host.example';
  const address = '12D3KooWOwner';
  const mountSignedIn = async (started = false) => {
    const hosting = {
      authKeys: { [host]: 'saved-key' },
      signedIn: { service: { node: host }, signedInAt: 1 },
      communities: { board: { forgeRpcUrl: host, anchorPrivateKey: 'device-only' } },
    };
    testState.account.forgeHosting = hosting;
    const community = {
      address,
      signer: { address: 'minter' },
      roles: { [address]: { role: 'owner' } },
      anchor: { publicKey: address },
      suggested: { uiType: 'author' },
      started: true,
      publishAnchorRecord: vi.fn(),
      start: vi.fn(),
    };
    const pkc = Object.assign(new EventEmitter(), {
      communities: [{ publicKey: address, started }],
      createCommunity: vi.fn().mockResolvedValue(community),
      destroy: testState.destroy,
    });
    testState.connectToForge.mockResolvedValue({ pkc });
    await act(async () => root.render(createElement(ProfileProbe)));
    return { pkc, community, hosting };
  };

  it('discovers a profile started in Forum while the owner page is open, without creating or signing anything', async () => {
    const { pkc, community, hosting } = await mountSignedIn();
    expect(forgeProfile.canCreate).toBe(true);
    expect(pkc.createCommunity).not.toHaveBeenCalled();
    pkc.communities = [{ publicKey: address, started: true }];
    await act(async () => {
      pkc.emit('communitieschange', { communities: pkc.communities });
    });
    await act(async () => root.render(createElement(ProfileProbe)));
    expect(forgeProfile.profile).toMatchObject({ address, forgeRpcUrl: host });
    expect(forgeProfile.canCreate).toBe(false);
    expect(testState.account.forgeHosting).toMatchObject(hosting);
    expect(pkc.createCommunity).toHaveBeenCalledExactlyOnceWith({ address });
    expect(community.start).not.toHaveBeenCalled();
    expect(community.publishAnchorRecord).not.toHaveBeenCalled();
    expect(createAnchorIpnsRecord).not.toHaveBeenCalled();
    expect(pkc.listenerCount('communitieschange')).toBe(0);
    expect(testState.destroy).toHaveBeenCalledOnce();
  });

  it('reconciles an already running profile from the initial hosted list after a reload', async () => {
    await mountSignedIn(true);
    await act(async () => root.render(createElement(ProfileProbe)));
    expect(forgeProfile.profile?.address).toBe(address);
    expect(forgeProfile.canCreate).toBe(false);
  });

  it('ignores unrelated or unverified communities and a late lookup after a credential change', async () => {
    const { pkc, community, hosting } = await mountSignedIn();
    const notify = () => pkc.emit('communitieschange', { communities: pkc.communities });
    pkc.communities = [{ publicKey: 'other', started: true }];
    notify();
    expect(pkc.createCommunity).not.toHaveBeenCalled();
    pkc.communities = [{ publicKey: address, started: true }];
    pkc.createCommunity.mockResolvedValueOnce({ ...community, roles: {} });
    await act(async () => {
      notify();
    });
    expect(testState.account.forgeHosting).toEqual(hosting);
    await act(async () => {
      notify();
      testState.account.forgeHosting = { ...hosting, authKeys: { [host]: 'replacement' } };
    });
    expect(pkc.createCommunity).toHaveBeenCalledTimes(2);
    expect(testState.account.forgeHosting).toEqual({ ...hosting, authKeys: { [host]: 'replacement' } });
  });

  it.each([0, '57'])('creates the profile only when asked, using the available anchor sequence %s', async (sequence) => {
    const start = vi.fn(async () => {});
    const publishAnchorRecord = vi.fn(async () => ({}));
    const createCommunity = vi.fn(
      async (_options: Record<string, unknown>): Promise<Record<string, unknown>> => ({
        address: '12D3KooWOwner',
        signer: { address: '12D3KooWMinter' },
        prepareAnchorPublish: async () => {
          if (!sequence) throw { data: { nodeError: 'ERR_UNABLE_TO_DETERMINE_ANCHOR_SEQUENCE' } };
          return { nextSequence: sequence };
        },
        publishAnchorRecord,
        start,
        delete: vi.fn(),
      }),
    );
    createCommunity.mockResolvedValueOnce({});
    testState.connectToForge.mockResolvedValue({ pkc: { createCommunity, destroy: testState.destroy }, challenges: {} });
    await act(async () => {
      root.render(createElement(ProfileProbe));
    });
    expect(forgeProfile).toMatchObject({ canCreate: true, profile: undefined, state: { status: 'idle' } });
    expect(testState.connectToForge).not.toHaveBeenCalled();

    await act(async () => forgeProfile.create());
    expect(createCommunity).toHaveBeenCalledWith({
      roles: { '12D3KooWOwner': { role: 'owner' } },
      suggested: { uiType: 'author' },
      settings: {
        challenges: [{ name: 'fail', options: { error: 'Only the owner can post to this profile.' }, publicOptions: ['error'], exclude: [{ roles: ['owner'] }] }],
        pages: { posts: [{ name: 'new', preloaded: true }], replies: [] },
        fetchThumbnailUrls: false,
      },
      anchor: { publicKey: '12D3KooWOwner' },
    });
    // the account key signs the anchor record; only its public address reaches the host
    expect(createAnchorIpnsRecord).toHaveBeenCalledWith({
      anchorSigner: { address: '12D3KooWOwner', privateKey: 'account-key' },
      minterIpnsName: '12D3KooWMinter',
      sequence,
    });
    expect(JSON.stringify(createCommunity.mock.calls)).not.toContain('account-key');
    expect(start).toHaveBeenCalledOnce();
    expect(testState.destroy).toHaveBeenCalledOnce();
    expect(forgeProfile).toMatchObject({
      canCreate: false,
      profile: { forgeRpcUrl: 'wss://host.example', address: '12D3KooWOwner', createdAt: expect.any(Number) },
      state: { status: 'idle' },
    });
  });

  it('titles a profile created again with the display name chosen at sign-up', async () => {
    testState.account.author = { address: '12D3KooWOwner', displayName: ' Me ' };
    const createCommunity = vi.fn(
      async (_options: Record<string, unknown>): Promise<Record<string, unknown>> => ({
        address: '12D3KooWOwner',
        signer: { address: '12D3KooWMinter' },
        publishAnchorRecord: vi.fn(async () => ({})),
        start: vi.fn(async () => {}),
        delete: vi.fn(),
      }),
    );
    createCommunity.mockResolvedValueOnce({});
    testState.connectToForge.mockResolvedValue({ pkc: { createCommunity, destroy: testState.destroy }, challenges: {} });
    await act(async () => {
      root.render(createElement(ProfileProbe));
    });

    await act(async () => forgeProfile.create());
    expect(createCommunity).toHaveBeenCalledWith(expect.objectContaining({ title: 'Me', suggested: { uiType: 'author' } }));
    delete testState.account.author;
  });

  it('retries a stopped profile without generating another minter or caching a failed start', async () => {
    const address = '12D3KooWOwner';
    const start = vi.fn().mockRejectedValueOnce(new Error('start failed')).mockResolvedValue(undefined);
    const publishAnchorRecord = vi.fn();
    const createCommunity = vi.fn(async () => ({
      address,
      anchor: { publicKey: address },
      suggested: { uiType: 'author' },
      roles: { [address]: { role: 'owner' } },
      signer: { address: 'minter' },
      publishAnchorRecord,
      anchorRecordSequence: '0',
      start,
    }));
    testState.connectToForge.mockResolvedValue({ pkc: { createCommunity, destroy: testState.destroy } });
    await act(async () => root.render(createElement(ProfileProbe)));
    await act(async () => forgeProfile.create());
    expect(forgeProfile).toMatchObject({ canCreate: true, profile: undefined, state: { status: 'failed' } });
    await act(async () => forgeProfile.create());
    expect(forgeProfile.profile?.address).toBe(address);
    expect(createCommunity).toHaveBeenCalledTimes(2);
    expect(publishAnchorRecord).not.toHaveBeenCalled();
  });

  it('reports why the profile could not be created and keeps offering it', async () => {
    const createCommunity = vi.fn().mockRejectedValue({ message: 'Community limit reached' });
    createCommunity.mockResolvedValueOnce({});
    testState.connectToForge.mockResolvedValue({ pkc: { createCommunity, destroy: testState.destroy }, challenges: {} });
    await act(async () => {
      root.render(createElement(ProfileProbe));
    });

    await act(async () => forgeProfile.create());
    expect(forgeProfile).toMatchObject({ canCreate: true, profile: undefined, state: { status: 'failed', error: 'Community limit reached' } });
    expect(testState.destroy).toHaveBeenCalledOnce();
  });
});
