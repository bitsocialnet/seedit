import { getPkcAddressFromPublicKey } from '@bitsocial/bitsocial-react-hooks/dist/lib/pkc-address.js';
import type PKC from '@pkcprotocol/pkc-js';
import { DEFAULT_ACCOUNT_SERVICE, type AccountService } from '@bitsocial/account-client';

/**
 * Community hosting on the default host (Forge RPC), for creating a community when the account runs no node of its
 * own, and for editing the private settings of a community the default host runs (only the hosting node has them).
 *
 * The host only creates and runs the community. The account keeps browsing and posting over its own P2P client, and
 * it keeps the community's anchor key: Seedit generates the key, saves it in the account, and signs the anchor record
 * itself, so the host never holds it.
 *
 * Forge RPC is the default. VITE_FORGE_RPC_URL names another host's RPC websocket, e.g. ws://127.0.0.1:9876, or "off".
 */

export type ForgePkc = Awaited<ReturnType<typeof PKC>>;
type ForgeRpcSettings = NonNullable<ForgePkc['clients']['pkcRpcClients'][string]['settings']>;
export type ForgeChallenges = NonNullable<ForgeRpcSettings['challenges']>;

/** `deletedAt` marks a community deleted from the host; its anchor key is kept, since it still owns the address. */
export type ForgeHostedCommunity = { forgeRpcUrl?: string; anchorPrivateKey?: string; createdAt?: number; deletedAt?: number };

/**
 * The account's profile (BSIP-14): a community anchored at the account's own signing key, so its address is the
 * account's key address and there is no other key to keep.
 */
export type ForgeProfile = { forgeRpcUrl: string; address: string; createdAt: number };

/** The signed-in host account on this device; without it the account cannot publish (see use-sign-in). */
export type ForgeSignedIn = { service: AccountService; email: string; signedInAt: number };
export type AccountBinding = { host: string; email: string };

/** Kept on the account, so account export backs up the anchor keys. */
export type ForgeHosting = {
  authKeys: Record<string, string>;
  communities: Record<string, ForgeHostedCommunity>;
  profile?: ForgeProfile;
  signedIn?: ForgeSignedIn;
  browsingGuest?: true;
  imported?: true;
  /** Its owner continued without email: the key exists only on this device, and no service knows it. */
  deviceOnly?: true;
  /** This device used it before its owner logged in to another account. Log-out goes back to it, but it still has to sign up to post. */
  earlierIdentity?: true;
  bindings?: AccountBinding[];
  pending?: AccountBinding;
};

// An explicit RPC URL includes the node's own auth key. Never append an account service token to it.
export const hasOwnNode = (account: Record<string, any> | undefined) => {
  const defaults = globalThis.window?.defaultPkcOptions?.pkcRpcClientsOptions;
  const urls: string[] = account?.pkcOptions?.pkcRpcClientsOptions ?? [];
  return urls.some((url) => !Array.isArray(defaults) || !defaults.includes(url));
};

const normalizeForgeRpcUrl = (value: string) => {
  const url = new URL(value.trim());
  const loopback = url.hostname === 'localhost' || url.hostname === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(url.hostname);
  if ((url.protocol !== 'wss:' && !(url.protocol === 'ws:' && loopback)) || url.username || url.password || url.search || url.hash || !/^\/*$/.test(url.pathname)) {
    throw new Error('The profile host must use a secure WebSocket URL without credentials or a path.');
  }
  return url.origin;
};

/** The default host, or undefined when it is switched off or misconfigured. */
export const getForgeRpcUrl = (): string | undefined => {
  const configured = import.meta.env.VITE_FORGE_RPC_URL?.trim();
  if (configured === 'off') return undefined;
  try {
    return normalizeForgeRpcUrl(configured || DEFAULT_ACCOUNT_SERVICE);
  } catch {
    return undefined;
  }
};

export const readForgeHosting = (account: object | undefined): ForgeHosting => {
  const stored = account && 'forgeHosting' in account ? (account.forgeHosting as Partial<ForgeHosting> | undefined) : undefined;
  return {
    authKeys: stored?.authKeys ?? {},
    communities: stored?.communities ?? {},
    ...(stored?.profile ? { profile: stored.profile } : {}),
    ...(stored?.browsingGuest === true ? { browsingGuest: true } : {}),
    ...(stored?.bindings ? { bindings: stored.bindings } : {}),
    ...(stored?.pending ? { pending: stored.pending } : {}),
    ...(stored?.imported ? { imported: true } : {}),
    ...(stored?.deviceOnly ? { deviceOnly: true } : {}),
    ...(stored?.earlierIdentity ? { earlierIdentity: true } : {}),
    ...(stored?.signedIn?.service ? { signedIn: stored.signedIn } : {}),
  };
};

/** The host running `communityAddress` for this account, if it does: one of its communities, or its profile. */
export const getForgeRpcUrlFor = (account: object | undefined, communityAddress: string | undefined): string | undefined => {
  if (!communityAddress) return undefined;
  const { communities, profile } = readForgeHosting(account);
  const hosted = communities[communityAddress];
  if (hosted && !hosted.deletedAt) return hosted.forgeRpcUrl;
  return profile?.address === communityAddress ? profile.forgeRpcUrl : undefined;
};

const PROFILE_OWNER_ONLY_ERROR = 'Only the owner can post to this profile.';

/**
 * A profile as BSIP-14 configures one for an owner who reaches its node only over pubsub: the challenge exchange
 * stays on, every publisher but the owner fails the owner-only challenge, and only the owner's posts get a page.
 * The host has no other path for the owner to publish on, so the feed-only flavor that turns the exchange off is
 * not available there.
 */
export const getProfileCreateOptions = (ownerAddress: string) => ({
  roles: { [ownerAddress]: { role: 'owner' } },
  suggested: { uiType: 'author' },
  settings: {
    challenges: [{ name: 'fail', options: { error: PROFILE_OWNER_ONLY_ERROR }, publicOptions: ['error'], exclude: [{ roles: ['owner'] }] }],
    pages: { posts: [{ name: 'new', preloaded: true }], replies: [] },
  },
});

/** The HTTP origin of the host's RPC websocket URL, which the signed message names. */
export const getForgeHttpOrigin = (forgeRpcUrl: string) => normalizeForgeRpcUrl(forgeRpcUrl).replace(/^ws/, 'http');

const base64ToBytes = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
const bytesToBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
const base64UrlToBase64 = (base64Url: string) => {
  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  return base64 + '='.repeat((4 - (base64.length % 4)) % 4);
};

// PKCS #8 header for an Ed25519 key; a pkc private key is the 32-byte seed that follows it.
const PKCS8_ED25519_PREFIX = [0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20];

/** Signs like a pkc-js signer; stored signers may lack publicKey, so it is derived from the seed. */
const getSigningKey = async (privateKeyBase64: string) => {
  const seed = base64ToBytes(privateKeyBase64);
  if (seed.length !== 32) throw new Error('account key is not an ed25519 key');
  const key = await crypto.subtle.importKey('pkcs8', new Uint8Array([...PKCS8_ED25519_PREFIX, ...seed]), { name: 'Ed25519' }, true, ['sign']);
  const { x } = await crypto.subtle.exportKey('jwk', key);
  if (!x) throw new Error('could not derive the account public key');
  return { key, publicKey: base64UrlToBase64(x) };
};

// Only accept the key for this exact community. Never import a session, an RPC URL or other
// account settings from the file, even when the owner selected a full Seedit backup.
export const readCommunityKeyBackup = async (address: string, json: string) => {
  const data = JSON.parse(json);
  const key = data?.address === address ? data.anchorPrivateKey : data?.account?.forgeHosting?.communities?.[address]?.anchorPrivateKey;
  if (typeof key !== 'string' || !/^[A-Za-z0-9+/]{43}=?$/.test(key)) throw new Error('Invalid community key');
  const { publicKey } = await getSigningKey(key);
  if (getPkcAddressFromPublicKey(publicKey) !== address) throw new Error('Community key mismatch');
  return key;
};

export const signWithAccountKey = async (privateKeyBase64: string, message: string) => {
  const { key, publicKey } = await getSigningKey(privateKeyBase64);
  const signature = new Uint8Array(await crypto.subtle.sign('Ed25519', key, new TextEncoder().encode(message)));
  return { publicKey, signature: bytesToBase64(signature) };
};

const FORGE_CONNECT_TIMEOUT_MS = 20_000;

/** A pkc-js client that talks only to the host; the account's own client is untouched. */
export const connectToForge = async (forgeRpcUrl: string, authKey: string) => {
  if (!/^[A-Za-z0-9_-]+$/.test(authKey)) throw new Error('invalid community host credential');
  // Keep the node implementation out of the initial feed download.
  const { default: PKC } = await import('@pkcprotocol/pkc-js');
  const pkc = await PKC({ pkcRpcClientsOptions: [`${normalizeForgeRpcUrl(forgeRpcUrl)}/${authKey}`] });
  try {
    const rpcClient = Object.values(pkc.clients.pkcRpcClients)[0];
    if (!rpcClient) throw new Error('no community host client');
    // pkc-js subscribes to the RPC settings on its own; they carry the challenges the host offers.
    const settings =
      rpcClient.settings ??
      (await new Promise<ForgeRpcSettings>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('the community host did not answer')), FORGE_CONNECT_TIMEOUT_MS);
        rpcClient.once('settingschange', (newSettings) => {
          clearTimeout(timer);
          resolve(newSettings);
        });
        pkc.once('error', (error) => {
          clearTimeout(timer);
          reject(error);
        });
      }));
    pkc.on('error', () => {});
    return { pkc, challenges: settings.challenges ?? {} };
  } catch (error) {
    await pkc.destroy().catch(() => {});
    throw error;
  }
};

/**
 * pkc-js rejects RPC calls with the plain JSON-RPC error object, not an Error. The host's message is only its error
 * class ("Permission denied"); the cause, such as a reached community limit, is in `data.reason`.
 */
export const toError = (error: unknown) => {
  const reason: unknown = error && typeof error === 'object' && 'data' in error ? Reflect.get(Object(error.data), 'reason') : undefined;
  if (typeof reason === 'string' && reason) return new Error(reason);
  if (error instanceof Error) return error;
  const message = error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' ? error.message : String(error);
  return new Error(message);
};

// Only used for explicit creation without a known previous host. A move must resolve its previous sequence.
const prepareProfileCreation = async (community: Extract<ForgeCommunity, { prepareAnchorPublish: unknown }>) =>
  community.prepareAnchorPublish().catch((error: unknown) => {
    const data = error && typeof error === 'object' && 'data' in error ? Object(error.data) : undefined;
    // A personal pkc-js RPC returns the code directly. Forge wraps it as nodeError.
    const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
    if (
      code === 'ERR_UNABLE_TO_DETERMINE_ANCHOR_SEQUENCE' ||
      data?.nodeError === 'ERR_UNABLE_TO_DETERMINE_ANCHOR_SEQUENCE' ||
      data?.reason === 'No anchor record has been published for this community; sign sequence 0'
    )
      return { hasPersistedAnchorRecord: false, nextSequence: 0 };
    throw error;
  });

export class ForgeClaimFailure extends Error {
  constructor(
    readonly outcome: 'refused' | 'removed',
    cause: unknown,
  ) {
    super(toError(cause).message);
  }
}

/**
 * Creates the community on the host under the anchor, then signs and hands the host the anchor record that points at
 * the minter key the host holds. The caller starts it.
 */
export const hostCommunityOnForge = async (
  pkc: ForgePkc,
  createOptions: Record<string, unknown>,
  anchorSigner: { address: string; privateKey: string },
  history: 'fresh' | 'check' | 'rotate' = 'fresh',
  assertDelegation?: (community: ForgeCommunity, sequence: string | number) => Promise<void>,
) => {
  const { createAnchorIpnsRecord } = await import('@pkcprotocol/pkc-js');
  // The host refuses node-side thumbnail fetches: on a shared node, any poster's link could make them reach internal addresses.
  const settings = { ...(createOptions.settings && typeof createOptions.settings === 'object' ? createOptions.settings : {}), fetchThumbnailUrls: false };
  const community = await pkc
    .createCommunity({ ...createOptions, settings, anchor: { publicKey: anchorSigner.address } } as Parameters<ForgePkc['createCommunity']>[0])
    .catch((error: unknown) => {
      const data = error && typeof error === 'object' && 'data' in error ? Object(error.data) : undefined;
      if (data?.requiredPermission === 'maxCommunities') throw new ForgeClaimFailure('refused', error);
      throw toError(error);
    });
  const minterAddress = community.signer?.address;
  if (!('publishAnchorRecord' in community) || !minterAddress) throw new Error('the community host did not create a community it runs');
  try {
    // A moved profile already has a record on the network. Never fall back to sequence zero on a failed rotation.
    const sequence =
      history === 'rotate' ? (await community.prepareAnchorPublish()).nextSequence : history === 'check' ? (await prepareProfileCreation(community)).nextSequence : 0;
    // A caller may require a still-active account and a new profile, never a move.
    if (assertDelegation) await assertDelegation(community, sequence);
    const record = await createAnchorIpnsRecord({ anchorSigner, minterIpnsName: minterAddress, sequence });
    if (assertDelegation) await assertDelegation(community, sequence);
    await community.publishAnchorRecord(record);
  } catch (error) {
    // Until its anchor record is published the community is only a claim, and it still counts toward the account's limit.
    try {
      await community.delete();
    } catch {
      // The host may still own the claim. Keep its local entry and the original error.
      throw toError(error);
    }
    throw new ForgeClaimFailure('removed', error);
  }
  return { address: community.address, start: () => community.start().catch((error: unknown) => Promise.reject(toError(error))) };
};

export type ForgeCommunity = Awaited<ReturnType<ForgePkc['createCommunity']>>;

/** Opens a community this account owns on the host, the node that holds its private settings. */
export const openForgeCommunity = (pkc: ForgePkc, address: string): Promise<ForgeCommunity> =>
  pkc.createCommunity({ address }).catch((error: unknown) => Promise.reject(toError(error)));

// The fields the settings pages read; settings (challenges included) only reach a client of the hosting node.
const FORGE_COMMUNITY_FIELDS = [
  'address',
  'title',
  'description',
  'rules',
  'roles',
  'features',
  'suggested',
  'flairs',
  'settings',
  'challenges',
  'createdAt',
  'updatedAt',
];

/** A plain copy of the community's fields, so a later update on the client cannot change a copy already rendered. */
export const readForgeCommunity = (community: ForgeCommunity): Record<string, any> =>
  structuredClone(Object.fromEntries(FORGE_COMMUNITY_FIELDS.map((field) => [field, Reflect.get(community, field)])));

export const editForgeCommunity = (community: ForgeCommunity, communityEdit: Record<string, unknown>) =>
  community.edit(communityEdit as Parameters<ForgeCommunity['edit']>[0]).catch((error: unknown) => Promise.reject(toError(error)));

export const deleteForgeCommunity = (community: ForgeCommunity) => community.delete().catch((error: unknown) => Promise.reject(toError(error)));

/** Only resume an owner-scoped BSIP-14 community. Never delegate to an unrelated minter. */
export const isAccountProfile = (community: ForgeCommunity, address: string): community is Extract<ForgeCommunity, { publishAnchorRecord: unknown }> =>
  'publishAnchorRecord' in community &&
  community.address === address &&
  community.anchor?.publicKey === address &&
  community.suggested?.uiType === 'author' &&
  community.roles?.[address]?.role === 'owner' &&
  !Object.entries(community.roles).some(([key, role]) => key !== address && role.role === 'owner') &&
  Boolean(community.signer?.address);

export const ensureHostedProfile = async (
  pkc: ForgePkc,
  signer: { address: string; privateKey: string },
  title?: string,
  { feedOnly = false, rotate = false, checkHistory = false }: { feedOnly?: boolean; rotate?: boolean; checkHistory?: boolean } = {},
) => {
  const existing = await openForgeCommunity(pkc, signer.address);
  if (!('publishAnchorRecord' in existing)) {
    const profile = getProfileCreateOptions(signer.address);
    // A desktop owner can publish directly to their node over RPC, without a public challenge topic.
    const settings = feedOnly ? { ...profile.settings, disablePubsubChallengeExchange: true } : profile.settings;
    const created = await hostCommunityOnForge(pkc, { ...profile, settings, ...(title ? { title } : {}) }, signer, rotate ? 'rotate' : checkHistory ? 'check' : 'fresh');
    await created.start();
    return;
  }
  if (!isAccountProfile(existing, signer.address)) throw new Error('This community is not your author profile.');
  const { createAnchorIpnsRecord } = await import('@pkcprotocol/pkc-js');
  if (rotate) {
    const { nextSequence } = await existing.prepareAnchorPublish();
    await existing.publishAnchorRecord(await createAnchorIpnsRecord({ anchorSigner: signer, minterIpnsName: existing.signer.address, sequence: nextSequence }));
  } else if (existing.anchorRecordSequence === undefined && !existing.started) {
    const prepared = await prepareProfileCreation(existing);
    if (!prepared.hasPersistedAnchorRecord) {
      const record = await createAnchorIpnsRecord({ anchorSigner: signer, minterIpnsName: existing.signer.address, sequence: prepared.nextSequence });
      await existing.publishAnchorRecord(record);
    }
  }
  if (!existing.started) await existing.start();
};
