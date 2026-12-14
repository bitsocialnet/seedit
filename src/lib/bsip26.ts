// BSIP-26 at bitsocialnet/BSIPs@173fe80. Keep this browser module and the official
// vectors in sync across Seedit, Bitsocial Forum and the Forge dashboard.
import unicode from './bsip26-unicode.json' with { type: 'json' };

const errors = [
  'invalid_request',
  'invalid_email',
  'invalid_challenge',
  'invalid_signature',
  'invalid_login',
  'invalid_code',
  'mfa_required',
  'invalid_mfa',
  'antispam_failed',
  'email_unverified',
  'account_disabled',
  'no_account',
  'email_taken',
  'key_taken',
  'rate_limited',
  'invalid_password',
  'invalid_key',
  'invalid_service',
  'unsupported_antispam',
  'unlock_failed',
  'request_failed',
  'subscription_active',
] as const;
export type ForgeAccountErrorCode = (typeof errors)[number];
class AccountError extends Error {
  constructor(readonly code: ForgeAccountErrorCode) {
    super(code);
  }
}
export function getForgeAccountErrorCode(error: unknown): ForgeAccountErrorCode {
  if (error instanceof AccountError) return error.code;
  return errors.find((code) => isObject(error) && error.code === code) ?? 'request_failed';
}
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
const encode = (s: string) => new TextEncoder().encode(s);
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const base64url = (bytes: Uint8Array) => base64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const decode = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

// Reject unassigned characters both in Unicode 16.0 and the current engine. Lone
// surrogates would otherwise silently collapse to U+FFFD during UTF-8 encoding.
function supported(text: string) {
  if (/[\p{Cn}\p{Cs}]/u.test(text)) return false;
  for (const ch of text) {
    const point = ch.codePointAt(0) ?? -1;
    if (point > 127 && !unicode.ranges.some((range) => point >= (range[0] ?? Infinity) && point <= (range[1] ?? -1))) return false;
  }
  return true;
}
export function normalizeEmail(input: string) {
  const email = input.normalize('NFC').trim().toLowerCase().normalize('NFC');
  const at = email.lastIndexOf('@');
  if (!supported(input) || !supported(email) || /[\p{White_Space}\p{Cc}\uFEFF]/u.test(email) || at <= 0 || at === email.length - 1 || encode(email).length > 254)
    throw new AccountError('invalid_email');
  return email;
}

export function normalizePassword(input: string) {
  const password = input.normalize('NFC');
  if (!supported(input) || !supported(password) || [...password].length < 8) throw new AccountError('invalid_password');
  return password;
}

export function normalizeBareKey(input: string) {
  const value = input.trim();
  if (!/^[A-Za-z0-9+/]{43}=?$/.test(value)) throw new AccountError('invalid_key');
  const padded = base64(decode(value));
  if (padded.slice(0, 43) !== value.slice(0, 43)) throw new AccountError('invalid_key');
  return padded;
}

async function argon(password: Uint8Array, salt: Uint8Array): Promise<Uint8Array> {
  if (typeof Worker === 'undefined') {
    const { deriveMaster } = await import('./bsip26-argon.js');
    return deriveMaster(password, salt);
  }
  const worker = new Worker(new URL('./bsip26-worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<Uint8Array>((resolve, reject) => {
      const fail = () => reject(new AccountError('request_failed'));
      worker.onerror = worker.onmessageerror = fail;
      worker.onmessage = ({ data }: MessageEvent<unknown>) => (data instanceof Uint8Array && data.length === 32 ? resolve(data) : fail());
      worker.postMessage({ password, salt });
    });
  } finally {
    worker.terminate();
  }
}

export async function deriveAccountSecrets(input: string, password: string) {
  const email = normalizeEmail(input);
  const bytes = encode(normalizePassword(password));
  try {
    const master = await argon(bytes, encode('bitsocial-account-v1:' + email));
    const key = await crypto.subtle.importKey('raw', new Uint8Array(master), 'HKDF', false, ['deriveBits', 'deriveKey']);
    master.fill(0);
    const hkdf = (purpose: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: encode('bitsocial-account-v1:' + purpose) });
    const authSecret = base64url(new Uint8Array(await crypto.subtle.deriveBits(hkdf('auth'), key, 256)));
    const wrapKey = await crypto.subtle.deriveKey(hkdf('key-wrap'), key, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return { email, authSecret, wrapKey };
  } finally {
    bytes.fill(0);
  }
}

export type EncryptedAccountKey = { v: 1; iv: string; ciphertext: string };
export async function encryptAccountKey(wrapKey: CryptoKey, privateKey: string): Promise<EncryptedAccountKey> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrapKey, decode(normalizeBareKey(privateKey)));
  return { v: 1, iv: base64url(iv), ciphertext: base64url(new Uint8Array(ciphertext)) };
}
export async function decryptAccountKey(wrapKey: CryptoKey, envelope: unknown) {
  try {
    if (
      !isObject(envelope) ||
      Object.keys(envelope).length !== 3 ||
      envelope.v !== 1 ||
      typeof envelope.iv !== 'string' ||
      !/^[\w-]{16}$/.test(envelope.iv) ||
      typeof envelope.ciphertext !== 'string' ||
      !/^[\w-]{64}$/.test(envelope.ciphertext)
    )
      throw new AccountError('unlock_failed');
    const seed = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(envelope.iv) }, wrapKey, decode(envelope.ciphertext));
    if (seed.byteLength !== 32) throw new AccountError('unlock_failed');
    return base64(new Uint8Array(seed));
  } catch {
    throw new AccountError('unlock_failed');
  }
}

export type AccountService = { host: string; api: string; settings?: string; node?: string; antispam?: { type: string; sitekey: string } };
export type ForgeSignIn = { authKey: string; credentialId?: string };
type Login = { service: AccountService; email: string; password: string };
type Credentials = Login & { accountPrivateKey: string; mfaCode?: string };
type Action = 'signup' | 'credentials' | 'delete';
type Sign = (key: string, message: string) => Promise<{ publicKey: string; signature: string }>;
const invalidService = (): never => {
  throw new AccountError('invalid_service');
};
const loopback = (url: URL) => ['localhost', '[::1]', '127.0.0.1'].includes(url.hostname);

function parsedUrl(value: string) {
  if (/[\s\\?#@]/u.test(value)) return invalidService();
  try {
    const url = new URL(value);
    if (url.username || url.password || !url.hostname) return invalidService();
    return url;
  } catch {
    return invalidService();
  }
}
function endpoint(value: unknown, node: boolean, local: boolean) {
  if (typeof value !== 'string') return invalidService();
  const url = parsedUrl(value);
  if (url.protocol !== (node ? 'wss:' : 'https:') && !(local && loopback(url) && url.protocol === (node ? 'ws:' : 'http:'))) return invalidService();
  if (node ? !/^wss?:\/\/[^/]+\/?$/i.test(value) : (!/^https:\/\/[^/]+/i.test(value) && !/^http:\/\/[^/]+/i.test(value)) || value.endsWith('/')) return invalidService();
  return node ? url.origin : value;
}

// Optional extension. Validate saved discovery data too. The service's dashboard owns
// authentication and must never receive the app's bearer token in a URL.
export function accountSettingsUrl(service?: AccountService): string | undefined {
  const value = service?.settings;
  if (!service || typeof value !== 'string' || !/^https?:\/\//i.test(value) || /[\s\\]/u.test(value)) return;
  try {
    const url = new URL(value);
    const api = parsedUrl(service.api);
    if (url.origin !== api.origin || url.username || url.password) return;
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback(url) && loopback(parsedUrl('https://' + service.host)))) return;
    if ((url.search && url.search !== '?account=app') || (url.hash && !/^#[a-z-]+$/i.test(url.hash))) return;
    return url.href;
  } catch {
    return;
  }
}

// Sessions saved before this extension can discover the link on demand. An API
// change must never silently point an existing account at a different provider.
export async function refreshAccountSettings(service: AccountService): Promise<string | undefined> {
  const discovered = await discoverAccountService(service.host);
  if (discovered.host === service.host && discovered.api === service.api) return accountSettingsUrl(discovered);
  return undefined;
}

async function fetchJson(url: string, options: RequestInit) {
  try {
    const response = await fetch(url, {
      ...options,
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: AbortSignal.timeout(30000),
    });
    const body: unknown = await response.json();
    if (!isObject(body)) throw new AccountError('request_failed');
    if (!response.ok) throw new AccountError(getForgeAccountErrorCode(body.error ? { code: body.error } : undefined));
    return { status: response.status, body };
  } catch (error) {
    if (error instanceof AccountError) throw error;
    throw new AccountError('request_failed');
  }
}

export async function discoverAccountService(hostOrRpcUrl: string): Promise<AccountService> {
  const input = hostOrRpcUrl.trim();
  if (!/^(?:(?:wss?|https?):\/\/)?[^/]+\/?$/i.test(input)) return invalidService();
  const plain = !input.includes('://');
  const url = parsedUrl(plain ? 'https://' + input : input.replace(/^ws/i, 'http'));
  if (plain && loopback(url)) url.protocol = 'http:';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback(url))) return invalidService();
  const { body, status } = await fetchJson(url.origin + '/.well-known/bitsocial-account', { method: 'GET' });
  if (status !== 200 || body.v !== 1) return invalidService();
  const local = url.protocol === 'http:';
  const service: AccountService = { host: url.host, api: endpoint(body.api, false, local) };
  if (typeof body.settings === 'string') {
    const settings = accountSettingsUrl({ ...service, settings: body.settings });
    if (settings) service.settings = settings;
  }
  if (body.node !== undefined) service.node = endpoint(body.node, true, local);
  if (body.antispam !== undefined) {
    const check = body.antispam;
    if (!isObject(check) || typeof check.type !== 'string') return invalidService();
    if (check.type === 'turnstile' && (typeof check.sitekey !== 'string' || !check.sitekey)) return invalidService();
    service.antispam = { type: check.type, sitekey: typeof check.sitekey === 'string' ? check.sitekey : '' };
  }
  return service;
}

async function post(service: AccountService, action: Action | 'challenge' | 'verify' | 'login' | 'logout', payload: unknown, token?: string) {
  const api = endpoint(service.api, false, loopback(parsedUrl('https://' + service.host)));
  const { status, body } = await fetchJson(api + '/' + action, {
    method: 'POST',
    ...(token ? { headers: { authorization: 'Bearer ' + token } } : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }),
  });
  if ((action === 'signup' || action === 'credentials') && status === 202 && body.verification === 'email') throw new AccountError('email_unverified');
  if (status !== 200) throw new AccountError('request_failed');
  return body;
}

const validToken = (token: unknown): token is string => typeof token === 'string' && /^[A-Za-z0-9_-]{16,256}$/.test(token);
function session(result: Record<string, unknown>): ForgeSignIn {
  if (!validToken(result.token)) throw new AccountError('request_failed');
  return { authKey: result.token };
}
export async function logOutOnForge(service: AccountService, authKey: string) {
  if (!validToken(authKey)) throw new AccountError('invalid_request');
  await post(service, 'logout', undefined, authKey);
}

export function forgeAccountMessage(action: Action, api: string, challenge: string) {
  return ['bitsocial-account-v1', 'action: ' + action, 'service: ' + api, 'challenge: ' + challenge].join('\n');
}

export async function importAccountSigner(seed: string) {
  const prefix = [48, 46, 2, 1, 0, 48, 5, 6, 3, 43, 101, 112, 4, 34, 4, 32];
  const key = await crypto.subtle.importKey('pkcs8', new Uint8Array([...prefix, ...decode(normalizeBareKey(seed))]), 'Ed25519', true, ['sign']);
  const { x } = await crypto.subtle.exportKey('jwk', key);
  if (!x) throw new AccountError('invalid_key');
  return { key, publicKey: x.replace(/-/g, '+').replace(/_/g, '/') };
}

export function accountClient(label: string, sign: Sign) {
  async function proof(service: AccountService, action: Action, privateKey: string) {
    const { challenge, expiresAt } = await post(service, 'challenge', {});
    // The issuer enforces expiry. A client clock ahead of the server must not reject a fresh challenge.
    if (typeof challenge !== 'string' || !/^[!-~]{1,512}$/.test(challenge) || typeof expiresAt !== 'number' || !Number.isSafeInteger(expiresAt) || expiresAt <= 0)
      throw new AccountError('invalid_challenge');
    const signed = await sign(normalizeBareKey(privateKey), forgeAccountMessage(action, service.api, challenge));
    return { publicKey: signed.publicKey.replace(/=+$/, ''), challenge, signature: signed.signature.replace(/=+$/, '') };
  }
  async function write(action: 'signup' | 'credentials', input: Credentials, turnstileToken?: string) {
    const { service, accountPrivateKey } = input;
    const check = action === 'signup' ? service.antispam : undefined;
    if (check && check.type !== 'turnstile') throw new AccountError('unsupported_antispam');
    if (check && !turnstileToken) throw new AccountError('antispam_failed');
    const { email, authSecret, wrapKey } = await deriveAccountSecrets(input.email, input.password);
    const encryptedKey = await encryptAccountKey(wrapKey, accountPrivateKey);
    const keyProof = await proof(service, action, accountPrivateKey);
    return session(
      await post(service, action, {
        email,
        authSecret,
        encryptedKey,
        keyProof,
        ...(check ? { antispam: { type: check.type, token: turnstileToken } } : {}),
        ...(action === 'signup' ? { label } : input.mfaCode?.trim() ? { mfaCode: input.mfaCode.trim() } : {}),
      }),
    );
  }
  return {
    signUpOnForge: (input: Credentials & { turnstileToken?: string | undefined }) => write('signup', input, input.turnstileToken),
    changeForgeCredentials: (input: Credentials) => write('credentials', input),
    async verifyForgeAccount({ service, email: input, password, code, accountPrivateKey }: Credentials & { code: string }) {
      const { email, authSecret } = await deriveAccountSecrets(input, password);
      // Two tabs may have identical email and password but different signers.
      // Only the expected public key travels with the verification request.
      const { publicKey } = await importAccountSigner(accountPrivateKey);
      return session(await post(service, 'verify', { email, authSecret, code, label, expectedPublicKey: publicKey }));
    },
    async logInOnForge({ service, email: input, password, mfaCode }: Login & { mfaCode?: string }) {
      const { email, authSecret, wrapKey } = await deriveAccountSecrets(input, password);
      const result = await post(service, 'login', { email, authSecret, label, ...(mfaCode?.trim() && { mfaCode: mfaCode.trim() }) });
      const login = session(result);
      try {
        return { ...login, privateKey: await decryptAccountKey(wrapKey, result.encryptedKey) };
      } catch (error) {
        await logOutOnForge(service, login.authKey).catch(() => {});
        throw error;
      }
    },
    async deleteForgeAccount(service: AccountService, accountPrivateKey: string, mfaCode?: string) {
      await post(service, 'delete', { keyProof: await proof(service, 'delete', accountPrivateKey), ...(mfaCode?.trim() && { mfaCode: mfaCode.trim() }) });
    },
  };
}
