import { describe, expect, it, vi } from 'vitest';
import { contextBridge } from 'electron';
import { createDefaultPkcOptions } from './pkc-rpc-options.js';
import { DEFAULT_HTTP_ROUTER_URLS, DEFAULT_IPFS_GATEWAY_URLS } from '../src/lib/provider-defaults';

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: vi.fn() },
  ipcRenderer: { on: vi.fn(), send: vi.fn() },
  webUtils: {},
}));

describe('desktop providers', () => {
  it('keeps the preload and local node aligned with the browser without overriding local pubsub', async () => {
    await import('./preload.mjs');
    const options = createDefaultPkcOptions({ dataPath: '/tmp/pkc' });
    expect(options.httpRoutersOptions).toEqual(DEFAULT_HTTP_ROUTER_URLS);
    expect(options.ipfsGatewayUrls).toEqual(DEFAULT_IPFS_GATEWAY_URLS);
    expect(options.pubsubKuboRpcClientsOptions).toBeUndefined();
    expect(contextBridge.exposeInMainWorld).toHaveBeenCalledWith(
      'defaultPkcOptions',
      expect.objectContaining({
        httpRoutersOptions: DEFAULT_HTTP_ROUTER_URLS,
        pkcRpcClientsOptions: ['ws://localhost:9138'],
      }),
    );
  });
});
