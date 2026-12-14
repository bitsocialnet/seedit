import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decryptAccountKey, deriveAccountSecrets, encryptAccountKey, normalizePassword } from './bsip26';
import {
  changeForgeCredentials,
  deleteForgeAccount,
  discoverAccountService,
  getForgeAccountErrorCode,
  logInOnForge,
  logOutOnForge,
  normalizeBareKey,
  normalizeEmail,
  signUpOnForge,
  verifyForgeAccount,
} from './forge-account';
import vectors from './bsip26-vectors.json';

vi.mock('@pkcprotocol/pkc-js', () => ({ default: vi.fn(), createAnchorIpnsRecord: vi.fn() }));
const token = 'example-valid-token-0001';
const service = { host: 'accounts.example', api: vectors.cases[0].keyProof.service };
const first = vectors.cases[0];
const login = { service, email: first.emailInput, password: first.passwordInput };
const signup = { ...login, accountPrivateKey: first.accountPrivateKey };
const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const challenge = () => reply({ challenge: first.keyProof.challenge, expiresAt: Date.now() + 300000 });
const request = vi.fn<typeof fetch>();
const body = (index: number) => JSON.parse(String(request.mock.calls[index][1]?.body));

beforeEach(() => {
  vi.stubGlobal('fetch', request);
  vi.stubGlobal('Worker', undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  request.mockReset();
});

describe('BSIP-26 compatibility', () => {
  for (const v of vectors.emailNormalization)
    it('checks email ' + JSON.stringify(v.input), () => {
      if (v.valid === false) expect(() => normalizeEmail(v.input)).toThrow('invalid_email');
      else expect(normalizeEmail(v.input)).toEqual(v.email);
    });
  for (const v of vectors.passwordNormalization)
    it('checks password ' + JSON.stringify(v.input), () => {
      if (v.valid === false) expect(() => normalizePassword(v.input)).toThrow('invalid_password');
      else expect(Buffer.from(normalizePassword(v.input)).toString('hex')).toBe(v.nfcHex);
    });
  it('validates UTF-8 lengths, code points and canonical base64 without trimming passwords', () => {
    expect(() => normalizeEmail('é'.repeat(126) + '@a.b')).toThrow();
    expect(() => normalizePassword('😀'.repeat(7))).toThrow();
    expect(normalizePassword(' password ')).toBe(' password ');
    expect(() => normalizeBareKey(first.accountPrivateKey.slice(0, 42) + 'F')).toThrow('invalid_key');
  });
  for (const v of vectors.cases)
    it('matches the official ' + v.name + ' login, wrap and proof vectors', async () => {
      const { authSecret, wrapKey } = await deriveAccountSecrets(v.emailInput, v.passwordInput);
      expect(authSecret).toBe(v.authSecret);
      expect(wrapKey.extractable).toBe(false);
      await expect(decryptAccountKey(wrapKey, v.encryptedKey)).resolves.toBe(v.accountPrivateKey + '=');
      const encrypted = await encryptAccountKey(wrapKey, v.accountPrivateKey);
      expect(encrypted.iv).not.toBe(v.encryptedKey.iv);
      await expect(decryptAccountKey(wrapKey, encrypted)).resolves.toBe(v.accountPrivateKey + '=');
      request.mockResolvedValueOnce(reply({ challenge: v.keyProof.challenge, expiresAt: Date.now() + 300000 })).mockResolvedValueOnce(reply({ token }));
      await expect(signUpOnForge({ service, email: v.emailInput, password: v.passwordInput, accountPrivateKey: v.accountPrivateKey })).resolves.toEqual({
        authKey: token,
      });
      const payload = body(1);
      expect(payload).toEqual({
        email: v.email,
        authSecret: v.authSecret,
        label: expect.any(String),
        encryptedKey: expect.any(Object),
        keyProof: { challenge: v.keyProof.challenge, signature: v.keyProof.signature, publicKey: v.keyProof.publicKey },
      });
      await expect(decryptAccountKey(wrapKey, payload.encryptedKey)).resolves.toBe(v.accountPrivateKey + '=');
      expect(JSON.stringify(request.mock.calls)).not.toContain(v.accountPrivateKey);
    });
  it('discovers a service, checks Turnstile and completes pending verification', async () => {
    const antispam = { type: 'turnstile', sitekey: 'demo' };
    request.mockResolvedValueOnce(reply({ v: 1, api: service.api, antispam, other: true }));
    const discovered = await discoverAccountService('accounts.example');
    expect(request.mock.calls[0][0]).toBe('https://accounts.example/.well-known/bitsocial-account');
    expect(discovered).toEqual({ ...service, antispam });
    await expect(signUpOnForge({ ...signup, service: discovered })).rejects.toThrow('antispam_failed');
    request
      .mockResolvedValueOnce(challenge())
      .mockResolvedValueOnce(reply({ verification: 'email' }, 202))
      .mockResolvedValueOnce(reply({ token }));
    await expect(signUpOnForge({ ...signup, service: discovered, turnstileToken: 'pass' })).rejects.toThrow('email_unverified');
    expect(body(2).antispam).toEqual({ type: 'turnstile', token: 'pass' });
    await verifyForgeAccount({ ...login, code: '12345678' });
    expect(body(3)).toEqual({ email: first.email, authSecret: first.authSecret, code: '12345678', label: expect.any(String) });
  });
  it('keeps credentials on the discovered endpoints and signs distinct actions', async () => {
    request.mockResolvedValueOnce(challenge()).mockResolvedValueOnce(reply({ token })).mockResolvedValueOnce(challenge()).mockResolvedValueOnce(reply({}));
    await changeForgeCredentials(signup);
    await deleteForgeAccount(service, signup.accountPrivateKey);
    expect(body(1).keyProof.signature).not.toBe(first.keyProof.signature);
    expect(body(3)).toEqual({ keyProof: expect.any(Object) });
    expect(body(3).keyProof.signature).not.toBe(body(1).keyProof.signature);
    for (const [index, method] of ['challenge', 'credentials', 'challenge', 'delete'].entries()) {
      expect(request.mock.calls[index]).toEqual([service.api + '/' + method, expect.objectContaining({ method: 'POST', credentials: 'omit', redirect: 'error' })]);
    }
  });
  it('restores a known key and logs out without sending a body', async () => {
    request.mockResolvedValueOnce(reply({ token, encryptedKey: first.encryptedKey })).mockResolvedValueOnce(reply({}));
    expect(await logInOnForge(login)).toEqual({ authKey: token, privateKey: first.accountPrivateKey + '=' });
    await logOutOnForge(service, token);
    expect(request.mock.calls[1][1]?.headers).toEqual({ authorization: 'Bearer ' + token });
    expect(request.mock.calls[1][1]?.body).toBeUndefined();
  });
  it('rejects a modified envelope, revoking the token without making a replacement identity', async () => {
    request.mockResolvedValueOnce(reply({ token, encryptedKey: { ...first.encryptedKey, iterations: 1 } })).mockResolvedValueOnce(reply({}));
    await expect(logInOnForge(login)).rejects.toThrow('unlock_failed');
    expect(request.mock.calls[1][0]).toBe(service.api + '/logout');
  });
  it('rejects an expired challenge and sanitizes unknown errors', async () => {
    request.mockResolvedValueOnce(reply({ challenge: 'bad', expiresAt: 1 }));
    await expect(deleteForgeAccount(service, first.accountPrivateKey)).rejects.toThrow('invalid_challenge');
    expect(getForgeAccountErrorCode({ code: 'unknown' })).toBe('request_failed');
    request.mockResolvedValueOnce(reply({ error: 'unknown', message: 'private' }, 401));
    await expect(logInOnForge(login)).rejects.toThrow('request_failed');
  });
  it('rejects insecure discovery, credentials or fragments in endpoints, and non-bare nodes', async () => {
    await expect(discoverAccountService('ws://other.example')).rejects.toThrow('invalid_service');
    for (const extra of [
      { api: 'http://other.example/api' },
      { api: 'https://a:b@host.test/api' },
      { api: 'https://host.test/#' },
      { node: 'wss://host.test/path' },
      { node: 'ws://127.0.0.1' },
    ]) {
      request.mockResolvedValueOnce(reply({ v: 1, api: service.api, ...extra }));
      await expect(discoverAccountService('accounts.example')).rejects.toThrow('invalid_service');
    }
  });
});
