import { useCallback } from 'react';
import { createAccount, setAccount, setActiveAccount, useAccount } from '@bitsocial/bitsocial-react-hooks';
import accountsStore from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js';
import { logInOnForge, logOutOnForge, normalizeEmail, signUpOnForge } from '../lib/forge-account';
import { connectToForge, getForgeRpcUrl, openForgeCommunity, readForgeHosting } from '../lib/forge-hosting';
import { getTurnstileToken } from '../lib/media-hosting';
import useSignInModalStore from '../stores/use-sign-in-modal-store';
import { createProfileOnForge, updateForgeHosting, useCreatesOnDefaultHost } from './use-forge-hosting';

/**
 * Sign-up and log-in. Browsing needs no account, but publishing needs a signed-in one with a profile, so the default
 * host only ever hosts profiles of people who signed up. The account under the hood (the one the hooks library
 * creates on first load) is never shown: signing up adopts its key, logging in replaces it with the account's own.
 *
 * Off when the app has no default host or the user chose their own node: there is nobody to sign up with, so
 * publishing stays open as before.
 */

type StoredAccount = Record<string, any>;

const getAccounts = (): Record<string, StoredAccount> => accountsStore.getState().accounts ?? {};
const getActiveAccount = (): StoredAccount | undefined => {
  const { activeAccountId } = accountsStore.getState();
  return activeAccountId ? getAccounts()[activeAccountId] : undefined;
};

export const isSignedInAccount = (account: object | undefined) => {
  const { signedIn, authKeys } = readForgeHosting(account);
  return Boolean(signedIn && authKeys[signedIn.forgeRpcUrl]);
};

const requireForgeRpcUrl = () => {
  const forgeRpcUrl = getForgeRpcUrl();
  if (!forgeRpcUrl) throw new Error('sign-up is not available in this app');
  return forgeRpcUrl;
};

const setDisplayName = async (accountId: string, displayName: string) => {
  const account = getAccounts()[accountId];
  if (!account) return;
  await setAccount({ ...account, author: { ...account.author, displayName } } as Parameters<typeof setAccount>[0]);
};

/** Creates an account the hooks library manages and returns it; the library makes it active only if it is the only one. */
const createHiddenAccount = async () => {
  const before = new Set(Object.keys(getAccounts()));
  await createAccount();
  const created = Object.values(getAccounts()).find((account) => !before.has(account.id));
  if (!created) throw new Error('could not create an account on this device');
  return created;
};

export type SignUpResult = { profileError?: string };

export const signUp = async ({ email, password, displayName }: { email: string; password: string; displayName: string }): Promise<SignUpResult> => {
  const forgeRpcUrl = requireForgeRpcUrl();
  const account = getActiveAccount();
  if (!account?.signer?.privateKey) throw new Error('this device has no account key yet; reload and try again');
  if (isSignedInAccount(account)) throw new Error('already logged in');
  const sitekey = import.meta.env.VITE_FORGE_RPC_TURNSTILE_SITEKEY?.trim();
  const turnstileToken = sitekey ? await getTurnstileToken(sitekey) : undefined;
  const { authKey, credentialId } = await signUpOnForge({ forgeRpcUrl, email, password, accountPrivateKey: account.signer.privateKey, displayName, turnstileToken });
  await updateForgeHosting(account.id, (hosting) => ({
    ...hosting,
    authKeys: { ...hosting.authKeys, [forgeRpcUrl]: authKey },
    signedIn: { forgeRpcUrl, email: normalizeEmail(email), ...(credentialId ? { credentialId } : {}), signedInAt: Date.now() },
  }));
  await setDisplayName(account.id, displayName);
  if (readForgeHosting(getAccounts()[account.id]).profile) return {};
  // The account exists either way; a profile that failed is created again from the profile page.
  return createProfileOnForge(forgeRpcUrl, account.id, displayName).then(
    () => ({}),
    (error: unknown) => ({ profileError: error instanceof Error ? error.message : String(error) }),
  );
};

/** The display name is the profile's title, which only the hosting node is sure to have; best effort. */
const restoreDisplayName = async (forgeRpcUrl: string, accountId: string, authKey: string, profileAddress: string) => {
  const { pkc } = await connectToForge(forgeRpcUrl, authKey);
  try {
    const profile = await openForgeCommunity(pkc, profileAddress);
    const title = typeof profile.title === 'string' ? profile.title.trim() : '';
    if (title && !getAccounts()[accountId]?.author?.displayName) await setDisplayName(accountId, title);
  } finally {
    await pkc.destroy().catch(() => {});
  }
};

export const logIn = async ({ email, password }: { email: string; password: string }) => {
  const forgeRpcUrl = requireForgeRpcUrl();
  const { authKey, credentialId, privateKey } = await logInOnForge({ forgeRpcUrl, email, password });
  const active = getActiveAccount();
  if (!active?.pkc) throw new Error('this device has no account yet; reload and try again');
  const signer = await active.pkc.createSigner({ privateKey, type: 'ed25519' });
  // An account that logged out on this device kept its history; logging back in returns to it.
  let account = Object.values(getAccounts()).find((candidate) => candidate.signer?.address === signer.address);
  if (!account) {
    const created = await createHiddenAccount();
    // The generated wallets belong to the generated key, so they are dropped with it.
    await setAccount({ ...created, signer, author: { address: signer.address } } as Parameters<typeof setAccount>[0]);
    account = getAccounts()[created.id];
    if (!account) throw new Error('could not save the account on this device');
  }
  const accountId: string = account.id;
  await updateForgeHosting(accountId, (hosting) => ({
    ...hosting,
    authKeys: { ...hosting.authKeys, [forgeRpcUrl]: authKey },
    signedIn: { forgeRpcUrl, email: normalizeEmail(email), ...(credentialId ? { credentialId } : {}), signedInAt: Date.now() },
    // The profile is anchored at the account key, so its address is the key's.
    profile: hosting.profile ?? { forgeRpcUrl, address: signer.address, createdAt: Date.now() },
  }));
  await setActiveAccount(account.name);
  if (!account.author?.displayName) void restoreDisplayName(forgeRpcUrl, accountId, authKey, signer.address).catch(() => {});
};

export const logOut = async () => {
  const account = getActiveAccount();
  if (!account) return;
  const { signedIn, authKeys } = readForgeHosting(account);
  const authKey = signedIn ? authKeys[signedIn.forgeRpcUrl] : undefined;
  if (signedIn && authKey) await logOutOnForge(signedIn.forgeRpcUrl, authKey).catch(() => {});
  await updateForgeHosting(account.id, ({ signedIn: _signedIn, ...hosting }) => {
    const remaining = { ...hosting.authKeys };
    if (signedIn) delete remaining[signedIn.forgeRpcUrl];
    return { ...hosting, authKeys: remaining };
  });
  // The device keeps browsing with an account nobody is signed in to; this one stays for the next log-in.
  const signedOut =
    Object.values(getAccounts()).find((candidate) => candidate.id !== account.id && !readForgeHosting(candidate).signedIn) ?? (await createHiddenAccount());
  await setActiveAccount(signedOut.name);
};

export const useSignIn = () => {
  const account = useAccount();
  const available = useCreatesOnDefaultHost();
  const hosting = readForgeHosting(account);
  return {
    available,
    signedIn: available && isSignedInAccount(account),
    email: hosting.signedIn?.email,
    profileAddress: hosting.profile?.address,
    signUp,
    logIn,
    logOut,
  };
};

/**
 * For actions that publish: returns true when the account may publish, otherwise opens sign-up and returns false.
 * Always true where sign-in is not available.
 */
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
