import { describe, expect, it, vi } from 'vitest';
import { startPkcRpcServer } from './start-pkc-rpc-core.js';

describe('startPkcRpcServer', () => {
  it('keeps localhost keyless without logging the remote key or RPC messages', async () => {
    const handlers = new Map();
    const server = {
      on: vi.fn((event, handler) => handlers.set(event, handler)),
      ws: { on: vi.fn() },
    };
    const PKCRpcModule = {
      PKCWsServer: vi.fn(async () => server),
    };
    const pkcOptions = { dataPath: '/tmp/seedit-pkc' };
    const logger = { log: vi.fn() };

    await startPkcRpcServer({
      PKCRpcModule,
      port: 9138,
      pkcOptions,
      authKey: 'test-auth-key',
      logger,
    });

    expect(PKCRpcModule.PKCWsServer).toHaveBeenCalledWith({
      port: 9138,
      pkcOptions,
      authKey: 'test-auth-key',
    });
    expect(logger.log.mock.calls.flat().join(' ')).not.toContain('test-auth-key');
    expect(logger.log).toHaveBeenCalledWith('pkc rpc: listening on ws://localhost:9138 (local connections only)');
    expect(logger.log).toHaveBeenCalledWith('pkc rpc: remote access disabled');
    handlers.get('error')(new Error('test-auth-key'));
    expect(logger.log).toHaveBeenCalledWith('pkc rpc error');
    expect(logger.log.mock.calls.flat().join(' ')).not.toContain('test-auth-key');
    expect(server.ws.on).not.toHaveBeenCalled();
  });
});
