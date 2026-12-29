import { useCallback } from 'react';
import { createAccount, importAccount, getEthWalletFromPkcPrivateKey, setAccount, setActiveAccount, useAccount } from '@bitsocial/bitsocial-react-hooks';
import accountsStore from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js';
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
  type AccountService,
} from '../lib/forge-account';
import { type AccountBinding, connectToForge, getForgeRpcUrl, hasOwnNode, isAccountProfile, openForgeCommunity, readForgeHosting } from '../lib/forge-hosting';
import { deleteAccountAfterStarterWrites } from '../lib/utils/starter-account-persistence';
import { useProfileStore } from '../stores/use-profile-store';
import { getTurnstileToken } from '../lib/media-hosting';
import { migrateProviderDefaults } from '../lib/provider-defaults';
import { queueAccountWrite } from '../stores/forge-account-write';
import useSignInModalStore from '../stores/use-sign-in-modal-store';
import { createProfileOnForge, updateForgeHosting, useCreatesOnDefaultHost } from './use-forge-hosting';

type StoredAccount = Record<string, any>;

const getAccounts = (): Record<string, StoredAccount> => accountsStore.getState().accounts ?? {};
export const getActiveAccount = (): StoredAccount | undefined => {
  const { activeAccountId } = accountsStore.getState();
  return activeAccountId ? getAccounts()[activeAccountId] : undefined;
};

export const isSignedInAccount = (account: object | undefined) => {
  const { signedIn, authKeys } = readForgeHosting(account);
  return Boolean(signedIn && authKeys[signedIn.service.node ?? signedIn.service.api]);
};

export const defaultAccountHost = () => {
  const url = getForgeRpcUrl();
  return url ? new URL(url).host : '';
};

const discover = (host?: string) => discoverAccountService(host?.trim() || getForgeRpcUrl() || '');

const assertActive = (account: StoredAccount) => {
  const current = getActiveAccount();
  if (account.id !== current?.id || current?.signer?.address !== account.signer.address) throw new Error('The active account changed.');
};

export const downloadAccountKey = async (accountId?: string) => {
  const account = accountId ? getAccounts()[accountId] : getActiveAccount();
  const content = normalizeBareKey(account?.signer?.privateKey ?? '').replace(/=+$/, '');
  const { exportFile } = await import('../lib/utils/file-export-utils');
  await exportFile({ content, fileName: `bitsocial-${account?.signer.address.slice(0, 12)}.txt`, mimeType: 'text/plain' });
};

// Prevent two dialogs from trying to switch the same device's active identity concurrently.
let changingSession = false;
const changeSession = async <T>(operation: () => Promise<T>): Promise<T> => {
  if (changingSession) throw new Error('An account request is already in progress.');
  changingSession = true;
  try {
    return await operation();
  } finally {
    changingSession = false;
  }
};

/** Creates an account the hooks library manages and returns it; the library makes it active only if it is the only one. */
const createHiddenAccount = async () => {
  const before = new Set(Object.keys(getAccounts()));
  await createAccount();
  const created = Object.values(getAccounts()).find((account) => !before.has(account.id));
  if (!created) throw new Error('could not create an account on this device');
  return created;
};

/** The authenticated RPC returns this account's communities only. A second device has no board anchor backups. */
const restoreHostedAccount = async (forgeRpcUrl: string, accountId: string, authKey: string, address: string) => {
  const initialProfile = readForgeHosting(getAccounts()[accountId]).profile;
  const { pkc } = await connectToForge(forgeRpcUrl, authKey);
  try {
    const candidate = await openForgeCommunity(pkc, address);
    const profile = isAccountProfile(candidate, address) && candidate.started ? candidate : undefined;
    await queueAccountWrite(async () => {
      const account = getAccounts()[accountId];
      const { profile: cached, ...hosting } = readForgeHosting(account);
      if (account?.signer?.address !== address || hosting.authKeys[forgeRpcUrl] !== authKey || hosting.signedIn?.service.node !== forgeRpcUrl) return;
      const communities = { ...hosting.communities };
      for (const entry of pkc.communities) {
        if (entry.publicKey && entry.publicKey !== address && !Object.hasOwn(communities, entry.publicKey)) communities[entry.publicKey] = { forgeRpcUrl };
      }
      const title = profile?.title?.trim();
      // A successful lookup can invalidate an old marker. Keep a new creation that raced the lookup.
      const restored = profile ? { address, forgeRpcUrl, createdAt: cached?.createdAt ?? Date.now() } : cached === initialProfile ? undefined : cached;
      await setAccount({
        ...account,
        ...(title && !account.author?.displayName ? { author: { ...account.author, displayName: title } } : {}),
        forgeHosting: { ...hosting, communities, ...(restored ? { profile: restored } : {}) },
      } as Parameters<typeof setAccount>[0]);
    });
  } finally {
    await pkc.destroy().catch(() => {});
  }
};

type Login = { email: string; password: string; host?: string; mfaCode?: string };
type Session = { service: AccountService; email: string; authKey: string };
type Registration = Login & { displayName?: string };
export type SignUpResult = { profileError?: string; verify?: (code: string) => Promise<SignUpResult> };

// Keep the email/key association after logout so a second signup with a different key cannot silently replace it.
const boundAccount = (host: string, email: string) =>
  // An abandoned verification is not proof that this email belongs to the guest key.
  Object.values(getAccounts()).find((account) => readForgeHosting(account).bindings?.some((binding) => binding.host === host && binding.email === email));

type AccountAccess = { session: Session; displayName?: string; restored?: false } | { session?: Session; restored: true; displayName?: never };

const saveAccountAccess = async (account: StoredAccount, { session, restored, displayName }: AccountAccess) =>
  queueAccountWrite(async () => {
    assertActive(account);
    const current = getAccounts()[account.id];
    const { browsingGuest: _guest, deviceOnly: _deviceOnly, earlierIdentity: _earlierIdentity, ...previous } = readForgeHosting(current);
    // BSIP-26 restores only the signer. Keep any saved wallet and record possible prior use of the seed.
    const next = restored ? { ...current, signerSeedExposed: true } : current;
    if (!session) {
      await setAccount({ ...next, forgeHosting: { ...previous, imported: true } } as Parameters<typeof setAccount>[0]);
      return;
    }
    const { service, email, authKey } = session;
    const { pending: _pending, imported: _imported, ...hosting } = previous;
    const bindings = [...(hosting.bindings ?? []).filter((binding) => binding.host !== service.host), { host: service.host, email }];
    await setAccount({
      ...next,
      ...(displayName && { author: { ...current.author, displayName } }),
      forgeHosting: {
        ...hosting,
        bindings,
        authKeys: { ...hosting.authKeys, [service.node ?? service.api]: authKey },
        signedIn: { service, email, signedInAt: Date.now() },
      },
    } as Parameters<typeof setAccount>[0]);

    // Move only this binding after the new session is durable. Each setAccount snapshots the whole account store,
    // so write serially. A cleanup failure may repeat the warning but must not revoke the saved session.
    const matches = (binding?: AccountBinding) => binding?.host === service.host && binding.email === email;
    for (const id of Object.keys(getAccounts())) {
      if (id === account.id) continue;
      const other = getAccounts()[id];
      const { bindings, pending, ...hosting } = readForgeHosting(other);
      if (!bindings?.some(matches) && !matches(pending)) continue;
      const forgeHosting = {
        ...hosting,
        ...(bindings && { bindings: bindings.filter((binding) => !matches(binding)) }),
        ...(pending && !matches(pending) && { pending }),
      };
      await setAccount({ ...other, forgeHosting } as Parameters<typeof setAccount>[0]).catch(() => console.warn('Could not clear an old account binding'));
    }
  });

const onOwnNode = (account: StoredAccount) =>
  hasOwnNode(account) || Boolean(account.pkcOptions?.pkcRpcClientsOptions?.length && useProfileStore.getState().profiles[account.signer.address]?.local);

const register = async ({ email: input, password, host, displayName, mfaCode }: Registration, signup: boolean): Promise<SignUpResult> => {
  const account = getActiveAccount();
  if (!account?.signer?.privateKey) throw new Error('Missing account key');
  const { signedIn, imported } = readForgeHosting(account);
  if (signup && signedIn) throw new Error('already logged in');
  if (!signup && !signedIn && !imported) throw new Error('Missing recovery key');
  const service = signedIn?.service ?? (await discover(host));
  const email = normalizeEmail(input);
  const existing = boundAccount(service.host, email);
  if (signup && existing && existing.id !== account.id) throw Object.assign(new Error('email_taken'), { code: 'email_taken' });
  const request = { service, email, password, accountPrivateKey: account.signer.privateKey };
  const submit = async () => {
    if (!signup) {
      assertActive(account);
      return changeForgeCredentials({ ...request, ...(mfaCode && { mfaCode }) });
    }
    if (service.antispam && service.antispam.type !== 'turnstile') throw Object.assign(new Error('unsupported_antispam'), { code: 'unsupported_antispam' });
    const turnstileToken = service.antispam ? await getTurnstileToken(service.antispam.sitekey, 'signup') : undefined;
    assertActive(account);
    return signUpOnForge({ ...request, turnstileToken });
  };
  const complete = async ({ authKey }: { authKey: string }): Promise<SignUpResult> => {
    try {
      await saveAccountAccess(account, { session: { service, email, authKey }, displayName });
    } catch (error) {
      await logOutOnForge(service, authKey).catch(() => {});
      throw error;
    }
    const current = getAccounts()[account.id];
    // An imported key may already have a profile on another node. Discover this host's
    // copy, but leave publishing or moving the profile to the owner's explicit action.
    if (!signup || imported) {
      if (!signedIn && service.node && !onOwnNode(current)) void restoreHostedAccount(service.node, account.id, authKey, account.signer.address).catch(() => {});
      return {};
    }
    if (readForgeHosting(current).profile) return {};
    try {
      if (onOwnNode(current)) {
        const { startLocalProfile } = await import('../lib/local-profile');
        const address = await startLocalProfile(current as Parameters<typeof startLocalProfile>[0]);
        useProfileStore.getState().update(address, { local: true });
      } else if (service.node) await createProfileOnForge(service.node, account.id, displayName);
      return {};
    } catch (error) {
      return { profileError: error instanceof Error ? error.message : String(error) };
    }
  };
  let result;
  try {
    result = await submit();
  } catch (error) {
    if (getForgeAccountErrorCode(error) !== 'email_unverified') throw error;
    if (signup) await updateForgeHosting(account.id, (hosting) => ({ ...hosting, pending: { host: service.host, email } }));
    // Never persist passwords or auth secrets. Verify with precisely the same service and key as the request.
    return {
      verify: (code: string) =>
        changeSession(async () => {
          assertActive(account);
          return complete(await verifyForgeAccount({ ...request, code }));
        }),
    };
  }
  return complete(result);
};

export const signUp = (request: Registration & { displayName: string }) => changeSession(() => register(request, true));
export const changeCredentials = (request: Login) => changeSession(() => register(request, false));

export class KeyConflict extends Error {
  constructor(
    readonly previousAccountId: string,
    readonly replacementAddress: string,
    readonly host: string,
    readonly email: string,
  ) {
    super('account_key_changed');
  }
}

/** Used on this device without a service, a restored key or a choice about email: an identity from before accounts. */
const isUnclaimed = (account: StoredAccount) => {
  const { signedIn, bindings, imported, deviceOnly, browsingGuest } = readForgeHosting(account);
  return !signedIn && !bindings?.length && !imported && !deviceOnly && !browsingGuest;
};

const activateKey = async (active: StoredAccount, privateKey: string, session?: Session, acceptedKeyChange?: KeyConflict) => {
  const signer = await active.pkc.createSigner({ privateKey, type: 'ed25519' });
  const existing = session && boundAccount(session.service.host, session.email);
  if (session && existing && existing.signer.address !== signer.address) {
    if (
      !acceptedKeyChange ||
      acceptedKeyChange.previousAccountId !== existing.id ||
      acceptedKeyChange.replacementAddress !== signer.address ||
      acceptedKeyChange.host !== session.service.host ||
      acceptedKeyChange.email !== session.email
    ) {
      throw new KeyConflict(existing.id, signer.address, session.service.host, session.email);
    }
  }
  const findByKey = () => Object.values(getAccounts()).find((candidate) => candidate.signer?.address === signer.address);
  if (!findByKey()) {
    const eth = await getEthWalletFromPkcPrivateKey(privateKey);
    const account = {
      id: crypto.randomUUID(),
      name: `Account ${signer.shortAddress ?? signer.address}`,
      version: active.version,
      // A restored key may have been used as a wallet before the HKDF migration.
      ethWalletDerivation: 'hkdf-v1',
      signerSeedExposed: true,
      createdAt: Math.floor(Date.now() / 1000),
      signer,
      author: { address: signer.address, ...(eth ? { wallets: { eth } } : {}) },
      ...(hasOwnNode(active) ? { pkcOptions: migrateProviderDefaults(active.pkcOptions) } : {}),
    };
    assertActive(active);
    await importAccount(JSON.stringify({ account }));
  }
  const account = findByKey();
  if (!account) throw new Error('The account could not be imported.');
  assertActive(active);
  const previous = readForgeHosting(account);
  if (previous.signedIn) throw new Error('already logged in');
  if (active.id !== account.id && isUnclaimed(active)) await updateForgeHosting(active.id, (hosting) => ({ ...hosting, earlierIdentity: true }));
  try {
    await setActiveAccount(account.name);
    await saveAccountAccess(account, { session, restored: true });
  } catch (error) {
    if (getActiveAccount()?.id === account.id && active.id !== account.id) await setActiveAccount(active.name).catch(() => {});
    throw error;
  }
  const node = session?.service.node;
  if (session && node && !onOwnNode(account)) void restoreHostedAccount(node, account.id, session.authKey, signer.address).catch(() => {});
};

/** Posts with the key already on this device, without an account service. It does not sync, so sign-up comes first. */
export const continueWithoutEmail = (displayName: string) =>
  changeSession(async () => {
    const account = getActiveAccount();
    if (!account?.signer) throw new Error('Missing account');
    if (isSignedInAccount(account)) throw new Error('already logged in');
    await queueAccountWrite(async () => {
      assertActive(account);
      const current = getAccounts()[account.id];
      const { browsingGuest: _guest, ...hosting } = readForgeHosting(current);
      await setAccount({
        ...current,
        author: { ...current.author, displayName },
        // A restored key keeps its own marker: a service may know it.
        forgeHosting: hosting.imported ? hosting : { ...hosting, deviceOnly: true },
      } as Parameters<typeof setAccount>[0]);
    });
  });

export const importAccountKey = (key: string) =>
  changeSession(async () => {
    const active = getActiveAccount();
    if (!active?.pkc) throw new Error('Missing account');
    await activateKey(active, normalizeBareKey(key.trim()));
  });

export const logIn = ({ email: input, password, host, mfaCode, acceptedKeyChange }: Login & { acceptedKeyChange?: KeyConflict }) =>
  changeSession(async () => {
    const active = getActiveAccount();
    if (!active?.pkc) throw new Error('Missing account');
    const service = await discover(host);
    const email = normalizeEmail(input);
    const { authKey, privateKey } = await logInOnForge({ service, email, password, ...(mfaCode && { mfaCode }) });
    try {
      await activateKey(active, privateKey, { service, email, authKey }, acceptedKeyChange);
    } catch (error) {
      await logOutOnForge(service, authKey).catch(() => {});
      throw error;
    }
  });

const leaveAccount = async (action: 'logout' | 'forget' | 'delete', mfaCode?: string) => {
  const account = getActiveAccount();
  if (!account) return;
  const { signedIn, authKeys, imported } = readForgeHosting(account);
  if (!signedIn && !imported) return;
  const candidates = Object.values(getAccounts()).filter((candidate) => candidate.id !== account.id);
  // Someone who used an identity here before logging in goes back to it; no other control reaches it.
  const ownIdentity = candidates.find((candidate) => {
    const { deviceOnly, earlierIdentity } = readForgeHosting(candidate);
    return deviceOnly || earlierIdentity;
  });
  const unusedGuest = candidates.find((candidate) => {
    const { browsingGuest, signedIn, profile, communities, authKeys, bindings, pending, imported } = readForgeHosting(candidate);
    return browsingGuest && !signedIn && !profile && !bindings?.length && !pending && !imported && !Object.keys(communities).length && !Object.keys(authKeys).length;
  });
  const previousGuest = ownIdentity ?? unusedGuest;
  const guest = previousGuest ?? (await createHiddenAccount());
  if (!previousGuest) await updateForgeHosting(guest.id, (hosting) => ({ ...hosting, browsingGuest: true }));
  assertActive(account);
  const service = signedIn?.service;
  const tokenKey = service?.node ?? service?.api;
  if (action === 'delete' && service) {
    try {
      await deleteForgeAccount(service, account.signer.privateKey, mfaCode);
    } catch (error) {
      // Retrying after successful deletion and a failed local write still needs to clear this login.
      if (getForgeAccountErrorCode(error) !== 'no_account') throw error;
    }
  }
  await updateForgeHosting(account.id, ({ signedIn: _signedIn, imported: _imported, ...hosting }) => {
    const remaining = { ...hosting.authKeys };
    if (tokenKey) delete remaining[tokenKey];
    if (action === 'delete' && hosting.bindings) hosting.bindings = hosting.bindings.filter((binding) => binding.host !== service?.host);
    return { ...hosting, authKeys: remaining };
  });
  try {
    if (getActiveAccount()?.id === account.id) await setActiveAccount(guest.name);
  } finally {
    if (action !== 'delete' && service && tokenKey && authKeys[tokenKey]) await logOutOnForge(service, authKeys[tokenKey]).catch(() => {});
  }
  if (action === 'forget') {
    await queueAccountWrite(async () => {
      if (getActiveAccount()?.id === account.id || getAccounts()[account.id]?.name !== account.name) throw new Error('The active account changed.');
      await deleteAccountAfterStarterWrites(account.name);
    });
  }
};

export const logOut = () => changeSession(() => leaveAccount('logout'));
export const forgetLocalAccount = () => changeSession(() => leaveAccount('forget'));
export const removeServiceAccount = (mfaCode?: string) => changeSession(() => leaveAccount('delete', mfaCode));

export const useSignIn = () => {
  const account = useAccount();
  const hosting = readForgeHosting(account);
  const available = useCreatesOnDefaultHost();
  return {
    available,
    signedIn: isSignedInAccount(account),
    imported: hosting.imported,
    serviceName: hosting.signedIn?.service.host,
    service: hosting.signedIn?.service,
    signedInAt: hosting.signedIn?.signedInAt,
    email: hosting.signedIn?.email,
    profileAddress: hosting.profile?.address,
    signUp,
    logIn,
    logOut,
  };
};

/** Only the default hosting path needs sign-in. Local keys and user-supplied nodes work independently. */
export const useRequireSignIn = () => {
  const account = useAccount();
  const available = useCreatesOnDefaultHost();
  const signedIn = isSignedInAccount(account);
  const open = useSignInModalStore((state) => state.open);
  return useCallback(() => {
    if (!available || signedIn) return true;
    open('signup');
    return false;
  }, [available, signedIn, open]);
};
