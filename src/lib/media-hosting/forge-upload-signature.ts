import { ed25519 } from '@noble/curves/ed25519.js';
import * as cborg from 'cborg';

// Spam blocker requests signed with the author's key, in the encoding 5chan uses (src/lib/spam-blocker-precheck-signature.ts).
// The server re-encodes the signed properties with cborg and checks the ed25519 signature over them.

const base64ToBytes = (base64: string) => Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));

/** CBOR encodes undefined as a value of its own, which the server would then sign over too. */
const withoutUndefined = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;

/** A random v4 UUID; `crypto.randomUUID` is missing from Safari before 15.4. */
const createUuid = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

const sign = (propsToSign: Record<string, unknown>, privateKey: string): Uint8Array<ArrayBuffer> => {
  const key = base64ToBytes(privateKey);
  const signature = {
    type: 'ed25519',
    publicKey: ed25519.getPublicKey(key),
    // noble only accepts a plain Uint8Array, which cborg's output is not when it is a Buffer.
    signature: ed25519.sign(Uint8Array.from(cborg.encode(propsToSign)), key),
    signedPropertyNames: Object.keys(propsToSign),
  };
  return Uint8Array.from(cborg.encode({ ...propsToSign, signature }));
};

interface AuthorIdentity {
  privateKey: string;
  communityAddress: string;
  authorAddress: string;
  authorName?: string;
  wallets?: Record<string, unknown>;
}

/**
 * A pre-check request for `POST /precheck/exemption`, which answers whether the community exempts this author.
 * It proves identity only: it grants no pass, and its session id is never redeemed.
 */
export const createSignedExemptionRequest = ({ privateKey, communityAddress, authorAddress, authorName, wallets }: AuthorIdentity) => {
  const timestamp = Math.floor(Date.now() / 1000);
  return sign(
    {
      sessionId: `precheck-${createUuid()}`,
      communityAddress,
      publication: { author: withoutUndefined({ address: authorAddress, name: authorName, wallets }), timestamp },
      timestamp,
    },
    privateKey,
  );
};

/** A `POST /upload/authorize` request for one file, which an exempt author gets a single-use token for. */
export const createSignedUploadAuthorizationRequest = ({
  privateKey,
  ...properties
}: AuthorIdentity & { upload: { sha256: string; byteLength: number; mimeType: string } }) =>
  sign(withoutUndefined({ ...properties, nonce: createUuid(), timestamp: Math.floor(Date.now() / 1000) }), privateKey);
