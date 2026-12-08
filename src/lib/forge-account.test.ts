import { afterEach, describe, expect, it, vi } from 'vitest';
import { decryptAccountKey, deriveAccountSecrets, encryptAccountKey, forgeAccountMessage, logInOnForge, logOutOnForge, signUpOnForge } from './forge-account';

vi.mock('@pkcprotocol/pkc-js', () => ({ default: vi.fn(), createAnchorIpnsRecord: vi.fn() }));

const toBase64 = (bytes: ArrayBuffer | Uint8Array) => Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).toString('base64');

/** A pkc-js style account key: the base64 32-byte ed25519 seed, with its base64 raw public key. */
const pkcAccountKey = async () => {
  const { privateKey, publicKey } = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const seed = new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey)).subarray(-32);
  return { privateKey: toBase64(seed), publicKey: toBase64(await crypto.subtle.exportKey('raw', publicKey)) };
};

const jsonResponse = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// Fewer rounds than the default keep the derivation tests fast; the default path is covered by sign-up and log-in.
const FAST = 1_000;

describe('account secrets', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('derives the same secret for the same email and password, whatever the email spelling', async () => {
    const a = await deriveAccountSecrets(' Me@Example.com ', 'correct horse', FAST);
    const b = await deriveAccountSecrets('me@example.com', 'correct horse', FAST);
    expect(a.authSecret).toBe(b.authSecret);
    expect(a.authSecret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect((await deriveAccountSecrets('me@example.com', 'wrong horse', FAST)).authSecret).not.toBe(a.authSecret);
    expect((await deriveAccountSecrets('you@example.com', 'correct horse', FAST)).authSecret).not.toBe(a.authSecret);
  });

  it('unlocks the account key only with the password that locked it', async () => {
    const { privateKey } = await pkcAccountKey();
    const { wrapKey } = await deriveAccountSecrets('me@example.com', 'correct horse', FAST);
    const encrypted = await encryptAccountKey(wrapKey, privateKey, FAST);
    expect(encrypted).toMatchObject({ v: 1, kdf: 'pbkdf2-sha256', iterations: FAST });
    expect(JSON.stringify(encrypted)).not.toContain(privateKey);
    await expect(decryptAccountKey(wrapKey, encrypted)).resolves.toBe(privateKey);
    const other = await deriveAccountSecrets('me@example.com', 'wrong horse', FAST);
    await expect(decryptAccountKey(other.wrapKey, encrypted)).rejects.toThrow('could not unlock the account key with this password');
  });
});

describe('account sign-up and log-in', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('signs up with the derived secret, the encrypted key and a proof from the account key, never the password', async () => {
    const account = await pkcAccountKey();
    const requests: { url: string; body?: Record<string, any> }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        requests.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
        return url.endsWith('/auth/key-challenge')
          ? jsonResponse(200, { challenge: 'kc.test.mac' })
          : jsonResponse(201, { authKey: 'fk_app', credentialId: 'cred-1', userId: 'u1' });
      }),
    );

    await expect(
      signUpOnForge({
        forgeRpcUrl: 'wss://rpc.example.com',
        email: 'Me@Example.com',
        password: 'correct horse',
        accountPrivateKey: account.privateKey,
        displayName: 'Me',
      }),
    ).resolves.toEqual({ authKey: 'fk_app', credentialId: 'cred-1' });

    expect(requests.map(({ url }) => url)).toEqual(['https://rpc.example.com/auth/key-challenge', 'https://rpc.example.com/auth/account/signup']);
    const body = requests[1].body ?? {};
    const { authSecret, wrapKey } = await deriveAccountSecrets('me@example.com', 'correct horse');
    expect(body).toMatchObject({
      email: 'me@example.com',
      authSecret,
      displayName: 'Me',
      label: 'seedit',
      keyProof: { publicKey: account.publicKey, challenge: 'kc.test.mac' },
    });
    await expect(decryptAccountKey(wrapKey, body.encryptedKey)).resolves.toBe(account.privateKey);
    const key = await crypto.subtle.importKey('raw', Buffer.from(account.publicKey, 'base64'), { name: 'Ed25519' }, false, ['verify']);
    const message = new TextEncoder().encode(forgeAccountMessage('https://rpc.example.com', 'kc.test.mac'));
    expect(await crypto.subtle.verify('Ed25519', key, Buffer.from(body.keyProof.signature, 'base64'), message)).toBe(true);
    const sent = JSON.stringify(requests);
    expect(sent).not.toContain('correct horse');
    expect(sent).not.toContain(account.privateKey);
  });

  it("reports the host's reason when it refuses the sign-up", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('/auth/key-challenge')
          ? jsonResponse(200, { challenge: 'kc.test.mac' })
          : jsonResponse(409, { error: 'Email already has an account', code: 'email_taken' }),
      ),
    );
    await expect(
      signUpOnForge({ forgeRpcUrl: 'wss://rpc.example.com', email: 'me@example.com', password: 'pw-123456', accountPrivateKey: (await pkcAccountKey()).privateKey }),
    ).rejects.toThrow('Email already has an account');
  });

  it('logs in and unlocks the stored key, also one locked with another round count', async () => {
    const account = await pkcAccountKey();
    const { wrapKey } = await deriveAccountSecrets('me@example.com', 'correct horse', FAST);
    const encryptedKey = await encryptAccountKey(wrapKey, account.privateKey, FAST);
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => jsonResponse(200, { authKey: 'fk_app', credentialId: 'cred-2', userId: 'u1', encryptedKey }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(logInOnForge({ forgeRpcUrl: 'wss://rpc.example.com', email: 'me@example.com', password: 'correct horse' })).resolves.toEqual({
      authKey: 'fk_app',
      credentialId: 'cred-2',
      privateKey: account.privateKey,
    });
    expect(fetchMock.mock.calls[0][0]).toBe('https://rpc.example.com/auth/account/login');
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      email: 'me@example.com',
      authSecret: (await deriveAccountSecrets('me@example.com', 'correct horse')).authSecret,
      label: 'seedit',
    });
  });

  it('reports a wrong password as the host words it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(401, { error: 'Wrong email or password', code: 'invalid_login' })),
    );
    await expect(logInOnForge({ forgeRpcUrl: 'wss://rpc.example.com', email: 'me@example.com', password: 'nope-nope' })).rejects.toThrow('Wrong email or password');
  });

  it('revokes the credential on log-out', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => jsonResponse(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await logOutOnForge('wss://rpc.example.com', 'fk_app');
    expect(fetchMock).toHaveBeenCalledWith('https://rpc.example.com/auth/account/logout', { method: 'POST', headers: { authorization: 'Bearer fk_app' } });
  });
});
