// BSIP-26 v1. The parameters are fixed locally and never read from the service.
import { argon2id } from 'hash-wasm';

export const deriveMaster = (password: Uint8Array, salt: Uint8Array) =>
  argon2id({ password, salt, memorySize: 65536, iterations: 3, parallelism: 4, hashLength: 32, outputType: 'binary' });
