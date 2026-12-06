import PKC, { createAnchorIpnsRecord } from '@pkcprotocol/pkc-js';

/**
 * Community hosting on the default host (Forge RPC), for creating a community when the account runs no node of its
 * own, and for editing the private settings of a community the default host runs (only the hosting node has them).
 *
 * The host only creates and runs the community. The account keeps browsing and posting over its own P2P client, and
 * it keeps the community's anchor key: Seedit generates the key, saves it in the account, and signs the anchor record
 * itself, so the host never holds it.
 *
 * Off unless VITE_FORGE_RPC_URL names the host's RPC websocket, e.g. ws://127.0.0.1:9876. Users never see the
 * host's name, so messages from here call it the community host.
 */

export type ForgePkc = Awaited<ReturnType<typeof PKC>>;
type ForgeRpcSettings = NonNullable<ForgePkc['clients']['pkcRpcClients'][string]['settings']>;
export type ForgeChallenges = NonNullable<ForgeRpcSettings['challenges']>;

/** `deletedAt` marks a community deleted from the host; its anchor key is kept, since it still owns the address. */
export type ForgeHostedCommunity = { forgeRpcUrl: string; anchorPrivateKey: string; createdAt: number; deletedAt?: number };

/**
 * The account's profile (BSIP-14): a community anchored at the account's own signing key, so its address is the
 * account's key address and there is no other key to keep.
 */
export type ForgeProfile = { forgeRpcUrl: string; address: string; createdAt: number };

/** Kept on the account, so account export backs up the anchor keys. */
export type ForgeHosting = { authKeys: Record<string, string>; communities: Record<string, ForgeHostedCommunity>; profile?: ForgeProfile };

export const getForgeRpcUrl = (): string | undefined => import.meta.env.VITE_FORGE_RPC_URL?.trim().replace(/\/+$/, '') || undefined;

export const readForgeHosting = (account: object | undefined): ForgeHosting => {
  const stored = account && 'forgeHosting' in account ? (account.forgeHosting as Partial<ForgeHosting> | undefined) : undefined;
  return { authKeys: stored?.authKeys ?? {}, communities: stored?.communities ?? {}, ...(stored?.profile ? { profile: stored.profile } : {}) };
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

/** The text the host's /auth/key-credential expects the account key to sign. */
export const forgeCredentialMessage = (service: string, challenge: string) => `forge-rpc-credential-v1\nservice: ${service}\nchallenge: ${challenge}`;

/** The HTTP origin of the host's RPC websocket URL, which the signed message names. */
export const getForgeHttpOrigin = (forgeRpcUrl: string) => new URL(forgeRpcUrl.replace(/^ws(s?):/i, 'http$1:')).origin;

const base64ToBytes = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
const bytesToBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
const base64UrlToBase64 = (base64Url: string) => {
  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  return base64 + '='.repeat((4 - (base64.length % 4)) % 4);
};

// PKCS #8 header for an Ed25519 key; a pkc private key is the 32-byte seed that follows it.
const PKCS8_ED25519_PREFIX = [0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20];

/** Signs like a pkc-js signer; stored signers may lack publicKey, so it is derived from the seed. */
const signWithAccountKey = async (privateKeyBase64: string, message: string) => {
  const seed = base64ToBytes(privateKeyBase64);
  if (seed.length !== 32) throw new Error('account key is not an ed25519 key');
  const key = await crypto.subtle.importKey('pkcs8', new Uint8Array([...PKCS8_ED25519_PREFIX, ...seed]), { name: 'Ed25519' }, true, ['sign']);
  const { x } = await crypto.subtle.exportKey('jwk', key);
  if (!x) throw new Error('could not derive the account public key');
  const signature = new Uint8Array(await crypto.subtle.sign('Ed25519', key, new TextEncoder().encode(message)));
  return { publicKey: base64UrlToBase64(x), signature: bytesToBase64(signature) };
};

const readJsonObject = async (response: Response): Promise<Record<string, unknown>> => {
  const json: unknown = await response.json().catch(() => undefined);
  return json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
};

const postToForge = async (url: string, body?: unknown) => {
  const response = await fetch(url, {
    method: 'POST',
    ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const { error } = await readJsonObject(response);
    throw new Error(typeof error === 'string' ? error : `the community host answered ${response.status}`);
  }
  return readJsonObject(response);
};

/** Gets a credential for the host by signing its challenge with the account's pkc key. */
export const requestForgeCredential = async (forgeRpcUrl: string, accountPrivateKey: string) => {
  const origin = getForgeHttpOrigin(forgeRpcUrl);
  const { challenge } = await postToForge(`${origin}/auth/key-challenge`);
  if (typeof challenge !== 'string') throw new Error('the community host sent no challenge');
  const { publicKey, signature } = await signWithAccountKey(accountPrivateKey, forgeCredentialMessage(origin, challenge));
  const { authKey } = await postToForge(`${origin}/auth/key-credential`, { publicKey, challenge, signature, label: 'seedit' });
  if (typeof authKey !== 'string') throw new Error('the community host sent no credential');
  return authKey;
};

const FORGE_CONNECT_TIMEOUT_MS = 20_000;

/** A pkc-js client that talks only to the host; the account's own client is untouched. */
export const connectToForge = async (forgeRpcUrl: string, authKey: string) => {
  const pkc = await PKC({ pkcRpcClientsOptions: [`${forgeRpcUrl}/${authKey}`] });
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
    pkc.on('error', (error) => console.warn('community host error:', error));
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

/**
 * Creates the community on the host under the anchor, then signs and hands the host the anchor record that points at
 * the minter key the host holds. The caller starts it.
 */
export const hostCommunityOnForge = async (pkc: ForgePkc, createOptions: Record<string, unknown>, anchorSigner: { address: string; privateKey: string }) => {
  // The host refuses node-side thumbnail fetches: on a shared node, any poster's link could make them reach internal addresses.
  const settings = { ...(createOptions.settings && typeof createOptions.settings === 'object' ? createOptions.settings : {}), fetchThumbnailUrls: false };
  const community = await pkc
    .createCommunity({ ...createOptions, settings, anchor: { publicKey: anchorSigner.address } } as Parameters<ForgePkc['createCommunity']>[0])
    .catch((error: unknown) => Promise.reject(toError(error)));
  const minterAddress = community.signer?.address;
  if (!('publishAnchorRecord' in community) || !minterAddress) throw new Error('the community host did not create a community it runs');
  try {
    // A new community's first anchor record is sequence 0; prepareAnchorPublish is only for re-publishing.
    await community.publishAnchorRecord(await createAnchorIpnsRecord({ anchorSigner, minterIpnsName: minterAddress, sequence: 0 }));
  } catch (error) {
    // Until its anchor record is published the community is only a claim, and it still counts toward the account's limit.
    await community.delete().catch(() => {});
    throw toError(error);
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
