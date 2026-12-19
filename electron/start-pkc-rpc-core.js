export const startPkcRpcServer = async ({ PKCRpcModule, port, pkcOptions, authKey, logger = console }) => {
  const pkcWebSocketServer = await PKCRpcModule.PKCWsServer({ port, pkcOptions, authKey });
  pkcWebSocketServer.on('error', () => logger.log('pkc rpc error'));

  logger.log(`pkc rpc: listening on ws://localhost:${port} (local connections only)`);
  logger.log('pkc rpc: remote access disabled');

  return pkcWebSocketServer;
};
