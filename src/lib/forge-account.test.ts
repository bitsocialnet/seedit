import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accountSettingsUrl, refreshAccountSettings, decryptAccountKey, deriveAccountSecrets, encryptAccountKey, normalizePassword } from '@bitsocial/account-client';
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
    await verifyForgeAccount({ ...signup, code: '12345678' });
    expect(body(3)).toEqual({ email: first.email, authSecret: first.authSecret, code: '12345678', label: expect.any(String), expectedPublicKey: first.accountPublicKey });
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
  it('accepts an issuer-valid challenge even when the local clock is ahead', async () => {
    request.mockResolvedValueOnce(reply({ challenge: first.keyProof.challenge, expiresAt: Date.now() - 60000 })).mockResolvedValueOnce(reply({}));
    await deleteForgeAccount(service, first.accountPrivateKey);
    expect(body(1).keyProof.challenge).toBe(first.keyProof.challenge);
  });
  it('rejects a malformed expiry without signing', async () => {
    request.mockResolvedValueOnce(reply({ challenge: first.keyProof.challenge, expiresAt: 0 }));
    await expect(deleteForgeAccount(service, first.accountPrivateKey)).rejects.toThrow('invalid_challenge');
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('rejects an expired challenge and sanitizes unknown errors', async () => {
    request.mockResolvedValueOnce(challenge()).mockResolvedValueOnce(reply({ error: 'invalid_challenge' }, 401));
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

describe('Optional service security extensions', () => {
  const origin = new URL(service.api).origin;
  const settings = origin + '/dashboard#security';
  it('validates optional settings on discovery and when loading an existing session', async () => {
    request.mockResolvedValueOnce(reply({ v: 1, api: service.api, settings }));
    expect(await discoverAccountService(service.host)).toEqual({ ...service, settings });
    for (const link of [
      'https://other.example/security',
      'javascript:alert(1)',
      settings.replace('://', '://user:password@'),
      origin + '/dashboard?token=secret',
      origin + '/dashboard#token=secret',
    ]) {
      request.mockResolvedValueOnce(reply({ v: 1, api: service.api, settings: link }));
      expect(await discoverAccountService(service.host)).toEqual(service);
      expect(accountSettingsUrl({ ...service, settings: link })).toBeUndefined();
    }
    const local = { host: 'localhost:9876', api: 'http://localhost:9876/v1', settings: 'http://localhost:9876/dashboard#security' };
    expect(accountSettingsUrl(local)).toBe(local.settings);
    expect(accountSettingsUrl({ ...local, host: service.host })).toBeUndefined();
  });
  it('refreshes the original account service only, without credentials or redirects', async () => {
    request.mockResolvedValueOnce(reply({ v: 1, api: service.api, settings })).mockResolvedValueOnce(reply({ v: 1, api: service.api + '/new', settings }));
    expect(await refreshAccountSettings(service)).toBe(settings);
    expect(await refreshAccountSettings(service)).toBeUndefined();
    expect(request.mock.calls[0]).toEqual([
      'https://accounts.example/.well-known/bitsocial-account',
      expect.objectContaining({ method: 'GET', credentials: 'omit', redirect: 'error' }),
    ]);
    expect(request.mock.calls[0][1]?.headers).toBeUndefined();
  });
  it('prompts only when required and sends authenticator or recovery codes in the login body', async () => {
    request
      .mockResolvedValueOnce(reply({ error: 'mfa_required' }, 403))
      .mockResolvedValueOnce(reply({ error: 'invalid_mfa' }, 401))
      .mockResolvedValueOnce(reply({ token, encryptedKey: first.encryptedKey }));
    await expect(logInOnForge(login)).rejects.toThrow('mfa_required');
    await expect(logInOnForge({ ...login, mfaCode: '001234' })).rejects.toThrow('invalid_mfa');
    await expect(logInOnForge({ ...login, mfaCode: ' ABC-def-007 ' })).resolves.toMatchObject({ authKey: token });
    expect(body(0)).not.toHaveProperty('mfaCode');
    expect(body(1).mfaCode).toBe('001234');
    expect(body(2).mfaCode).toBe('ABC-def-007');
    for (const [url] of request.mock.calls) expect(url).toBe(service.api + '/login');
  });
  it('uses a fresh proof after deletion prompts and keeps MFA out of email verification', async () => {
    request
      .mockResolvedValueOnce(challenge())
      .mockResolvedValueOnce(reply({ verification: 'email' }, 202))
      .mockResolvedValueOnce(reply({ token }))
      .mockResolvedValueOnce(challenge())
      .mockResolvedValueOnce(reply({ error: 'mfa_required' }, 403))
      .mockResolvedValueOnce(reply({ challenge: 'fresh', expiresAt: Date.now() + 50000 }))
      .mockResolvedValueOnce(reply({}));
    await expect(changeForgeCredentials({ ...signup, mfaCode: '000001' })).rejects.toThrow('email_unverified');
    await verifyForgeAccount({ ...signup, code: 'abc12345' });
    await expect(deleteForgeAccount(service, first.accountPrivateKey)).rejects.toThrow('mfa_required');
    await deleteForgeAccount(service, first.accountPrivateKey, '000002');
    expect(body(1).mfaCode).toBe('000001');
    expect(body(2)).not.toHaveProperty('mfaCode');
    expect(body(4)).not.toHaveProperty('mfaCode');
    expect(body(6)).toMatchObject({ mfaCode: '000002', keyProof: { challenge: 'fresh', publicKey: body(4).keyProof.publicKey } });
    expect(body(6).keyProof.signature).not.toBe(body(4).keyProof.signature);
  });
});
