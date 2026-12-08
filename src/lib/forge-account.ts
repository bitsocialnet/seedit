import { getForgeHttpOrigin, postToForge, signWithAccountKey } from './forge-hosting';

/**
 * Sign-up and log-in with the default host (Forge RPC), so a user's profile and key follow them to any device.
 *
 * The password never leaves the device. Seedit derives two values from it: an auth secret the host stores (scrypt
 * hashed) in place of a password, and a wrapping key that encrypts the account's signing key before the host keeps a
 * copy. The host can check the secret but cannot decrypt the key; a forgotten password loses the key unless the user
 * exported it.
 */

/** What the host keeps for the account: the signing key, encrypted on this device. */
export type EncryptedAccountKey = { v: 1; kdf: 'pbkdf2-sha256'; iterations: number; iv: string; ciphertext: string };

const KDF_ITERATIONS = 600_000;

const bytesToBase64Url = (bytes: Uint8Array) =>
  btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const base64UrlToBytes = (base64Url: string) => {
  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4)), (char) => char.charCodeAt(0));
};
const base64ToBytes = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
const bytesToBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

const hkdf = async (master: CryptoKey, info: string, usage: 'auth' | 'wrap') => {
  const params = { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: new TextEncoder().encode(info) };
  if (usage === 'auth') return new Uint8Array(await crypto.subtle.deriveBits(params, master, 256));
  return crypto.subtle.deriveKey(params, master, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
};

/** The auth secret sent to the host and the key that wraps the signing key, both from the password. */
export const deriveAccountSecrets = async (email: string, password: string, iterations = KDF_ITERATIONS) => {
  const passwordKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  // The email is the salt, so the same password gives different secrets for different accounts.
  const salt = new TextEncoder().encode(`forge-account-v1:${normalizeEmail(email)}`);
  const masterBits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, passwordKey, 256);
  const master = await crypto.subtle.importKey('raw', masterBits, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const authSecret = bytesToBase64Url((await hkdf(master, 'forge-auth-v1', 'auth')) as Uint8Array);
  const wrapKey = (await hkdf(master, 'forge-key-wrap-v1', 'wrap')) as CryptoKey;
  return { authSecret, wrapKey, iterations };
};

export const encryptAccountKey = async (wrapKey: CryptoKey, privateKeyBase64: string, iterations = KDF_ITERATIONS): Promise<EncryptedAccountKey> => {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrapKey, base64ToBytes(privateKeyBase64)));
  return { v: 1, kdf: 'pbkdf2-sha256', iterations, iv: bytesToBase64Url(iv), ciphertext: bytesToBase64Url(ciphertext) };
};

export const decryptAccountKey = async (wrapKey: CryptoKey, encrypted: EncryptedAccountKey) => {
  const plaintext = await crypto.subtle
    .decrypt({ name: 'AES-GCM', iv: base64UrlToBytes(encrypted.iv) }, wrapKey, base64UrlToBytes(encrypted.ciphertext))
    .catch(() => Promise.reject(new Error('could not unlock the account key with this password')));
  return bytesToBase64(new Uint8Array(plaintext));
};

const isEncryptedAccountKey = (value: unknown): value is EncryptedAccountKey =>
  Boolean(value) &&
  typeof value === 'object' &&
  Reflect.get(Object(value), 'v') === 1 &&
  typeof Reflect.get(Object(value), 'iv') === 'string' &&
  typeof Reflect.get(Object(value), 'ciphertext') === 'string' &&
  typeof Reflect.get(Object(value), 'iterations') === 'number';

/** The text the host's /auth/account/signup expects the account key to sign. */
export const forgeAccountMessage = (service: string, challenge: string) => `forge-rpc-account-v1\nservice: ${service}\nchallenge: ${challenge}`;

export type ForgeSignIn = { authKey: string; credentialId?: string };

const readSignIn = (body: Record<string, unknown>): ForgeSignIn => {
  if (typeof body.authKey !== 'string') throw new Error('the community host sent no credential');
  return { authKey: body.authKey, ...(typeof body.credentialId === 'string' ? { credentialId: body.credentialId } : {}) };
};

/** Creates the account on the host for this device's signing key, which it keeps only encrypted. */
export const signUpOnForge = async ({
  forgeRpcUrl,
  email,
  password,
  accountPrivateKey,
  displayName,
  turnstileToken,
}: {
  forgeRpcUrl: string;
  email: string;
  password: string;
  accountPrivateKey: string;
  displayName?: string;
  turnstileToken?: string;
}): Promise<ForgeSignIn> => {
  const origin = getForgeHttpOrigin(forgeRpcUrl);
  // The password derivation takes about a second, so the challenge is fetched meanwhile.
  const [{ authSecret, wrapKey, iterations }, { challenge }] = await Promise.all([deriveAccountSecrets(email, password), postToForge(`${origin}/auth/key-challenge`)]);
  const encryptedKey = await encryptAccountKey(wrapKey, accountPrivateKey, iterations);
  if (typeof challenge !== 'string') throw new Error('the community host sent no challenge');
  const { publicKey, signature } = await signWithAccountKey(accountPrivateKey, forgeAccountMessage(origin, challenge));
  const body = await postToForge(`${origin}/auth/account/signup`, {
    email: normalizeEmail(email),
    authSecret,
    encryptedKey,
    keyProof: { publicKey, challenge, signature },
    label: 'seedit',
    ...(displayName ? { displayName } : {}),
    ...(turnstileToken ? { turnstileToken } : {}),
  });
  return readSignIn(body);
};

/** Logs in on the host and unlocks the account's signing key with the password. */
export const logInOnForge = async ({ forgeRpcUrl, email, password }: { forgeRpcUrl: string; email: string; password: string }) => {
  const origin = getForgeHttpOrigin(forgeRpcUrl);
  const secrets = await deriveAccountSecrets(email, password);
  const body = await postToForge(`${origin}/auth/account/login`, { email: normalizeEmail(email), authSecret: secrets.authSecret, label: 'seedit' });
  const signIn = readSignIn(body);
  if (!isEncryptedAccountKey(body.encryptedKey)) throw new Error('the community host sent no account key');
  // The stored key names its own iteration count, so a later change of the default still opens older keys.
  const { wrapKey } = body.encryptedKey.iterations === secrets.iterations ? secrets : await deriveAccountSecrets(email, password, body.encryptedKey.iterations);
  return { ...signIn, privateKey: await decryptAccountKey(wrapKey, body.encryptedKey) };
};

/** Revokes this device's credential on the host. */
export const logOutOnForge = async (forgeRpcUrl: string, authKey: string) => {
  const origin = getForgeHttpOrigin(forgeRpcUrl);
  await fetch(`${origin}/auth/account/logout`, { method: 'POST', headers: { authorization: `Bearer ${authKey}` } });
};
