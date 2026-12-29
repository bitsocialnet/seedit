import type { Account, Community } from '@bitsocial/bitsocial-react-hooks';
import { getPkcAddressFromPublicKey } from '@bitsocial/bitsocial-react-hooks/dist/lib/pkc-address.js';
import accountsDatabase from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-database.js';
import accountsStore from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js';
import { DM_MAILBOX_ORIGINS, NATIVE_DMS_ENABLED } from '../constants/native-dms';
import { loadDmSdk } from './dm-sdk';
import type { DmRoute, DmSdk } from './dm-types';
import {
  connectToForge,
  editForgeCommunity,
  getProfileCreateOptions,
  hasOwnNode,
  hostCommunityOnForge,
  isAccountProfile,
  openForgeCommunity,
  readForgeHosting,
  signWithAccountKey,
} from './forge-hosting';
import { getPublishedProfileRecord } from './utils/author-profile-utils';

type Identity = { id: string; author: string };
type CurrentAccount = () => Account;
const authorKey = /^12D3KooW[1-9A-HJ-NP-Za-km-z]{44}$/;
class IdentityError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

const activeAccount = ({ activeAccountId, accounts } = accountsStore.getState()): Account | undefined => {
  if (!NATIVE_DMS_ENABLED || !activeAccountId) return;
  const account = accounts[activeAccountId];
  const signer = account?.signer;
  if (account?.id !== activeAccountId || !account.pkc || signer?.type !== 'ed25519' || !signer.privateKey || !authorKey.test(signer.address)) return;
  const { browsingGuest, signedIn, authKeys, profile, bindings, imported } = readForgeHosting(account);
  if (browsingGuest || (signedIn && !authKeys[signedIn.service.node ?? signedIn.service.api])) return;
  if (!signedIn && !imported && (profile || bindings?.length)) return;
  return account;
};

export const readDmIdentity = (): Identity | undefined => {
  const account = activeAccount();
  if (account) return { id: account.id, author: account.signer.address };
};

// Each tab has its own hooks store. Check the shared selection before
// opening the device and before enrolling a previously unmarked account.
export const isSelectedDmAccount = async (id: string) => (await accountsDatabase.accountsMetadataDatabase.getItem<string>('activeAccountId')) === id;

// Publication has its own lock and RPCs outside the mailbox client. An
// older sibling tab can change this value without sending a storage event.
const selectedProfileOwner = async (current: CurrentAccount) => {
  if (!(await isSelectedDmAccount(current().id))) throw new IdentityError('account-changed');
  return current();
};

const changedAccount = (a?: Account, b?: Account) =>
  a?.id !== b?.id ||
  a?.signer?.address !== b?.signer?.address ||
  a?.pkc !== b?.pkc ||
  a?.forgeHosting?.signedIn?.signedInAt !== b?.forgeHosting?.signedIn?.signedInAt ||
  a?.forgeHosting?.imported !== b?.forgeHosting?.imported ||
  a?.forgeHosting?.profile?.forgeRpcUrl !== b?.forgeHosting?.profile?.forgeRpcUrl;

export const watchDmIdentity = (onChange: (event?: 'logout') => void, onBlocks: () => void = onChange) =>
  accountsStore.subscribe((state, previous) => {
    const current = activeAccount(state);
    const before = activeAccount(previous);
    if (changedAccount(current, before)) {
      // Seedit removes credentials before selecting the fallback account.
      // A still-selected signer in between those writes is not a new local login.
      const prior = before?.forgeHosting;
      const next = current?.forgeHosting;
      const loggedOut = before?.id === current?.id && (prior?.imported || prior?.signedIn) && !next?.imported && !next?.signedIn;
      onChange(loggedOut ? 'logout' : undefined);
    } else if (current?.blockedAddresses !== before?.blockedAddresses) onBlocks();
  });

export const isDmBlocked = (peer: string): boolean => Boolean(activeAccount()?.blockedAddresses?.[peer]);

const validGrant = (sequence: number, start: number, expires: number) => {
  const now = Math.floor(Date.now() / 1000);
  return (
    Number.isInteger(sequence) &&
    sequence > 0 &&
    sequence <= 0xffffffff &&
    Number.isSafeInteger(start) &&
    start > 0 &&
    start <= now &&
    now < expires &&
    expires === start + 14 * 86400
  );
};

// Only the two canonical M1 grant encodings can reach the account signer. Never sign a message or a host challenge.
const grantMessage = (bytes: Uint8Array, author: string) => {
  if (bytes.length > 9000) throw new IdentityError('invalid-grant');
  const message = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  if (message.startsWith('[')) {
    const tuple = JSON.parse(message);
    if (Array.isArray(tuple) && tuple.length === 9 && JSON.stringify(tuple) === message) {
      const [domain, version, owner, origin, sequence, device, start, expires, enabled] = tuple;
      if (
        domain === 'bitsocial-chat/m1/route' &&
        version === 1 &&
        owner === author &&
        DM_MAILBOX_ORIGINS.includes(origin) &&
        typeof device === 'string' &&
        /^[a-zA-Z0-9_-]{43}$/.test(device) &&
        typeof enabled === 'boolean' &&
        validGrant(sequence, start, expires)
      )
        return message;
    }
  } else {
    const parts = message.split('\n');
    const [domain, owner, sequence, start, expires, keyPackage] = parts;
    if (
      parts.length === 6 &&
      domain === 'bitsocial-chat/m1/device/v2' &&
      owner === author &&
      /^[a-zA-Z0-9_-]{1,8192}$/.test(keyPackage) &&
      [sequence, start, expires].every((value) => String(Number(value)) === value) &&
      validGrant(Number(sequence), Number(start), Number(expires))
    )
      return message;
  }
  throw new IdentityError('invalid-grant');
};

const readProfile = async (current: CurrentAccount, peer: string) => {
  const account = current();
  if (!authorKey.test(peer)) throw new IdentityError('invalid-author');
  if (account.blockedAddresses?.[peer]) throw new IdentityError('blocked');
  const community: Community = await account.pkc.getCommunity({ publicKey: peer, abortSignal: AbortSignal.timeout(8500) });
  if (current().blockedAddresses?.[peer]) throw new IdentityError('blocked');
  // Never return the community instance (which may be local) or hook overlays to the SDK.
  const published = getPublishedProfileRecord(community);
  if (!published?.updatedAt) throw new IdentityError('profile-unavailable');
  const { anchor, roles, suggested } = published;
  if (community.address !== peer) throw new IdentityError('wrong-profile');
  if (suggested?.uiType !== 'author') throw new IdentityError('missing-profile');
  if (anchor?.publicKey !== peer || roles?.[peer]?.role !== 'owner') throw new IdentityError('wrong-profile');
  return { address: peer, anchor, roles, suggested };
};

// Explicit opt-in can make a new profile on a disposable local Full node. Never move an existing profile or delegate to an arbitrary host.
const canCreateLocalProfile = (account: Account) => {
  const { imported, signedIn, bindings, pending, profile } = readForgeHosting(account);
  if (imported || signedIn || bindings?.length || pending || profile || !hasOwnNode(account)) return false;
  const urls = account.pkcOptions.pkcRpcClientsOptions;
  if (urls.length !== 1) return false;
  const url = new URL(urls[0]);
  return ['ws:', 'wss:'].includes(url.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
};

// Inspect the destination before sending an invitation to a host. Recheck it
// at publication because an account or its hosted record may have changed.
const accessProfile = async (current: CurrentAccount, publication?: { route: DmRoute; verifyRoute: DmSdk['verifyRoute'] }) => {
  const account = current();
  const { profile, authKeys, signedIn } = readForgeHosting(account);
  const author = account.signer.address;
  if (profile) {
    if (profile.address !== author || signedIn?.service.node !== profile.forgeRpcUrl || !authKeys[profile.forgeRpcUrl]) throw new IdentityError('profile-required');
  } else if (!account.pkcOptions?.pkcRpcClientsOptions?.length) throw new IdentityError('profile-required');

  const hosted = profile && (await connectToForge(profile.forgeRpcUrl, authKeys[profile.forgeRpcUrl]));
  try {
    const pkc = current().pkc;
    const community = await openForgeCommunity(hosted?.pkc ?? pkc, author);
    const owner = publication ? await selectedProfileOwner(current) : current();
    if (!('publishAnchorRecord' in community)) {
      if (hosted || !canCreateLocalProfile(owner)) throw new IdentityError('profile-required');
      if (!publication) return;
      const { route } = publication;
      if (!route.enabled || route.sequence !== 1) throw new IdentityError('profile-required');
      const options = getProfileCreateOptions(author);
      const created = await hostCommunityOnForge(
        pkc,
        { ...options, suggested: { ...options.suggested, bitsocialChat: route }, settings: { ...options.settings, disablePubsubChallengeExchange: true } },
        { address: author, privateKey: owner.signer.privateKey },
        'check',
        async (claim, sequence) => {
          await selectedProfileOwner(current);
          if (String(sequence) !== '0' || !isAccountProfile(claim, author)) throw new IdentityError('profile-required');
        },
      );
      await selectedProfileOwner(current);
      await created.start();
      return;
    }
    if (!isAccountProfile(community, author)) throw new IdentityError('profile-required');
    const previous = community.suggested?.bitsocialChat as DmRoute | undefined;
    if (!community.started) {
      // The first local start can fail after the owner has already delegated.
      // Resume only that unpublished claim, never a stopped or moved public profile.
      if (!publication || !previous || !canCreateLocalProfile(owner) || community.updatedAt) throw new IdentityError('profile-required');
      const { route } = publication;
      if (!route.enabled || route.sequence !== 1 || previous.signature !== route.signature) throw new IdentityError('profile-required');
      publication.verifyRoute(previous, author);
      const anchor = await community.prepareAnchorPublish();
      await selectedProfileOwner(current);
      if (!anchor.hasPersistedAnchorRecord || anchor.currentAnchorRecordSequence !== '0') throw new IdentityError('profile-required');
      await community.start();
      return;
    }
    if (!publication) {
      if (previous) throw new IdentityError('device-changed');
      return;
    }
    const { route, verifyRoute } = publication;
    if (previous) {
      // Verify an expired grant at its last valid second solely for rollback protection.
      verifyRoute(previous, author, Math.min(Math.floor(Date.now() / 1000), previous.expires - 1), true);
      if (previous.signature === route.signature) return;
      if (previous.origin !== route.origin || previous.sequence >= route.sequence) throw new IdentityError('device-changed');
    }
    await editForgeCommunity(community, { suggested: { ...community.suggested, bitsocialChat: route } });
  } finally {
    await hosted?.pkc.destroy().catch(() => {});
  }
};

const confirmPublication = async (current: CurrentAccount, route: DmRoute, verifyRoute: DmSdk['verifyRoute']) => {
  // PKC's edit/start resolves before the next signed public record. Read it through the account's normal reader.
  const deadline = Date.now() + 20000;
  do {
    const profile = await readProfile(current, route.author).catch(() => undefined);
    current();
    const published = profile?.suggested?.bitsocialChat;
    if (published?.signature === route.signature) {
      verifyRoute(published, route.author, undefined, true);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  } while (Date.now() < deadline);
  throw new IdentityError('profile-unavailable');
};

export const createDmIdentity = ({ id, author }: Identity, sessionActive: () => boolean = () => true) => {
  const currentAuthor = () => {
    const active = readDmIdentity();
    return active?.id === id && active.author === author ? author : '';
  };
  // Observe even an A → B → A switch while an async operation is in flight.
  const run = async <T>(fallback: string, operation: (current: CurrentAccount) => Promise<T>) => {
    let changed = false;
    const stop = accountsStore.subscribe((state, previous) => {
      if (changedAccount(activeAccount(state), activeAccount(previous))) changed = true;
    });
    const current = () => {
      const account = activeAccount();
      if (changed || account?.id !== id || account.signer.address !== author || !sessionActive()) throw new IdentityError('account-changed');
      return account;
    };
    try {
      current();
      const result = await operation(current);
      current();
      return result;
    } catch (error) {
      current();
      // RPC exceptions can contain private node URLs and account data.
      throw error instanceof IdentityError ? error : new IdentityError(fallback);
    } finally {
      stop();
    }
  };
  return {
    currentAuthor,
    checkProfile: () => run('profile-required', (current) => accessProfile(current)),
    sign: (bytes: Uint8Array) =>
      run('invalid-grant', async (current) => {
        const message = grantMessage(bytes, author);
        const { publicKey, signature } = await signWithAccountKey(current().signer.privateKey, message);
        if (getPkcAddressFromPublicKey(publicKey) !== author) throw new IdentityError('invalid-grant');
        return Uint8Array.from(atob(signature), (char) => char.charCodeAt(0));
      }),
    lookup: (peer: string) => run('profile-unavailable', (current) => readProfile(current, peer)),
    publish: (route: DmRoute) =>
      run('profile-unavailable', async (current) => {
        const candidate = { ...route };
        const { verifyRoute } = await loadDmSdk();
        await navigator.locks.request('seedit/dm-profile/' + author, async () => {
          await selectedProfileOwner(current);
          const verified = verifyRoute(candidate, author, undefined, true);
          if (!DM_MAILBOX_ORIGINS.includes(verified.origin)) throw new IdentityError('untrusted-host');
          await accessProfile(current, { route: verified, verifyRoute });
          await confirmPublication(current, verified, verifyRoute);
        });
      }),
  };
};
