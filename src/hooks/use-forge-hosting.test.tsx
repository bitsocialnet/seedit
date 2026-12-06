// @vitest-environment jsdom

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
  connectToForge: vi.fn(),
  setAccount: vi.fn(async (account: Record<string, unknown>) => {
    testState.account = account;
  }),
  requestForgeCredential: vi.fn(),
  destroy: vi.fn(),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useAccount: () => testState.account, setAccount: testState.setAccount }));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js', () => ({
  default: { getState: () => ({ accounts: { [testState.account.id as string]: testState.account } }) },
}));
vi.mock('@pkcprotocol/pkc-js', () => ({ default: vi.fn(), createAnchorIpnsRecord: vi.fn(async () => new Uint8Array([7])) }));
vi.mock('../lib/forge-hosting', async () => ({
  ...(await vi.importActual<typeof import('../lib/forge-hosting')>('../lib/forge-hosting')),
  getForgeRpcUrl: () => 'wss://host.example',
  connectToForge: testState.connectToForge,
  requestForgeCredential: testState.requestForgeCredential,
}));

import { useForgeCommunity, useForgeHosting } from './use-forge-hosting';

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

describe('useForgeHosting', () => {
  beforeEach(() => {
    testState.connectToForge.mockReset();
    testState.requestForgeCredential.mockReset();
    testState.destroy.mockReset();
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
    expect(testState.requestForgeCredential).not.toHaveBeenCalled();

    await act(async () => finish({ pkc: { destroy: testState.destroy }, challenges: { spam: {} } }));
    expect(latest.state).toEqual({ status: 'connected', challenges: { spam: {} } });

    act(() => root.unmount());
    expect(testState.destroy).toHaveBeenCalledTimes(1);
    root = createRoot(container);
  });

  it('reports why it could not connect', async () => {
    testState.connectToForge.mockRejectedValue(new Error('host down'));
    testState.requestForgeCredential.mockRejectedValue(new Error('Anti-spam check failed'));
    await render(true);
    expect(latest.state).toEqual({ status: 'failed', error: 'Anti-spam check failed' });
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
    await act(async () => board.edit({ settings: { challenges } }));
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
