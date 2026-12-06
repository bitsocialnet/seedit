import { useEffect, useRef, useState } from 'react';
import { setAccount, useAccount } from '@bitsocial/bitsocial-react-hooks';
import accountsStore from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js';
import {
  connectToForge,
  deleteForgeCommunity,
  editForgeCommunity,
  getForgeRpcUrl,
  getForgeRpcUrlFor,
  getProfileCreateOptions,
  hostCommunityOnForge,
  openForgeCommunity,
  readForgeCommunity,
  readForgeHosting,
  requestForgeCredential,
  toError,
} from '../lib/forge-hosting';
import type { ForgeChallenges, ForgeCommunity, ForgeHosting, ForgePkc } from '../lib/forge-hosting';

// Writes to the latest stored account, so saving after an await cannot undo another edit.
const updateForgeHosting = async (accountId: string, update: (hosting: ForgeHosting) => ForgeHosting) => {
  const account = accountsStore.getState().accounts?.[accountId];
  if (!account) throw new Error('account not found');
  await setAccount({ ...account, forgeHosting: update(readForgeHosting(account)) } as Parameters<typeof setAccount>[0]);
};

const connectWithAccountKey = async (forgeRpcUrl: string, accountId: string) => {
  const account = accountsStore.getState().accounts?.[accountId];
  const accountPrivateKey: string | undefined = account?.signer?.privateKey;
  if (!accountPrivateKey) throw new Error('account has no signing key');
  const issueAuthKey = async () => {
    const authKey = await requestForgeCredential(forgeRpcUrl, accountPrivateKey);
    await updateForgeHosting(accountId, (hosting) => ({ ...hosting, authKeys: { ...hosting.authKeys, [forgeRpcUrl]: authKey } }));
    return authKey;
  };
  const savedAuthKey = readForgeHosting(account).authKeys[forgeRpcUrl];
  // A saved credential may have been revoked; get a new one once before giving up.
  return savedAuthKey
    ? connectToForge(forgeRpcUrl, savedAuthKey).catch(async () => connectToForge(forgeRpcUrl, await issueAuthKey()))
    : connectToForge(forgeRpcUrl, await issueAuthKey());
};

/** The node address the app itself configures (the desktop app's own node), which is not a node the user chose. */
const isAppDefaultRpcUrl = (rpcUrl: string) => {
  const appRpcUrls = window.defaultPkcOptions?.pkcRpcClientsOptions;
  return Array.isArray(appRpcUrls) && appRpcUrls.includes(rpcUrl);
};

/**
 * Whether new communities go to the default host. They do without asking, also from the desktop app, whose own node
 * goes offline with the computer. Someone who set an RPC address meant their own node, so a node that fails must not
 * send their community elsewhere.
 */
export const useCreatesOnDefaultHost = () => {
  const rpcUrls: string[] = useAccount()?.pkcOptions?.pkcRpcClientsOptions ?? [];
  return Boolean(getForgeRpcUrl()) && !rpcUrls.some((rpcUrl) => !isAppDefaultRpcUrl(rpcUrl));
};

export type ForgeHostingState = { status: 'off' } | { status: 'connecting' } | { status: 'connected'; challenges: ForgeChallenges } | { status: 'failed'; error: string };

type ConnectionResult = { connectionKey: string } & ({ status: 'connected'; challenges: ForgeChallenges } | { status: 'failed'; error: string });

/**
 * Creating a community on the default host. While `enabled`, it connects as soon as the caller mounts; the host's
 * client lives only as long as the caller and is used for nothing else.
 */
export const useForgeHosting = (enabled: boolean) => {
  const account = useAccount();
  const accountId: string | undefined = account?.id;
  const forgeRpcUrl = getForgeRpcUrl();
  const connectionKey = enabled && forgeRpcUrl && accountId ? `${forgeRpcUrl} ${accountId}` : undefined;
  const [result, setResult] = useState<ConnectionResult>();
  const pkcRef = useRef<ForgePkc | undefined>(undefined);

  useEffect(() => {
    if (!connectionKey || !forgeRpcUrl || !accountId) return;
    let cancelled = false;
    let pkc: ForgePkc | undefined;
    const connect = async () => {
      try {
        const connection = await connectWithAccountKey(forgeRpcUrl, accountId);
        if (cancelled) {
          await connection.pkc.destroy().catch(() => {});
          return;
        }
        pkc = connection.pkc;
        pkcRef.current = pkc;
        setResult({ connectionKey, status: 'connected', challenges: connection.challenges });
      } catch (error) {
        if (!cancelled) setResult({ connectionKey, status: 'failed', error: error instanceof Error ? error.message : String(error) });
      }
    };
    void connect();
    return () => {
      cancelled = true;
      if (pkcRef.current === pkc) pkcRef.current = undefined;
      void pkc?.destroy().catch(() => {});
    };
  }, [connectionKey, forgeRpcUrl, accountId]);

  // A result from an earlier connection (another account or host) does not describe this one.
  const state: ForgeHostingState = !connectionKey
    ? { status: 'off' }
    : result?.connectionKey !== connectionKey
      ? { status: 'connecting' }
      : result.status === 'connected'
        ? { status: 'connected', challenges: result.challenges }
        : { status: 'failed', error: result.error };

  /** Creates the community on the host under a new anchor key kept in the account; the caller starts it. */
  const createCommunity = async (createOptions: Record<string, unknown>) => {
    const pkc = pkcRef.current;
    if (!pkc || !forgeRpcUrl || !accountId) throw new Error('not connected to the community host');
    const anchorSigner = await pkc.createSigner();
    // Saved before the host sees the community, so the key that owns its address survives a closed tab.
    await updateForgeHosting(accountId, (hosting) => ({
      ...hosting,
      communities: { ...hosting.communities, [anchorSigner.address]: { forgeRpcUrl, anchorPrivateKey: anchorSigner.privateKey, createdAt: Date.now() } },
    }));
    return hostCommunityOnForge(pkc, createOptions, anchorSigner);
  };

  return { state, createCommunity };
};

export type ForgeCommunityState =
  | { status: 'off' }
  | { status: 'connecting' }
  | { status: 'connected'; community: Record<string, any>; challenges: ForgeChallenges }
  | { status: 'failed'; error: string };

type CommunityResult = { connectionKey: string } & (
  | { status: 'connected'; community: Record<string, any>; challenges: ForgeChallenges }
  | { status: 'failed'; error: string }
);

/**
 * A community the default host runs for this account, opened on the host: only the hosting node has a community's
 * private settings, such as its challenges. Off for any other community. The host's client lives only as long as the
 * caller.
 */
export const useForgeCommunity = (communityAddress: string | undefined) => {
  const account = useAccount();
  const accountId: string | undefined = account?.id;
  const forgeRpcUrl = getForgeRpcUrlFor(account, communityAddress);
  const connectionKey = forgeRpcUrl && accountId && communityAddress ? `${forgeRpcUrl} ${accountId} ${communityAddress}` : undefined;
  const [result, setResult] = useState<CommunityResult>();
  const communityRef = useRef<ForgeCommunity | undefined>(undefined);

  useEffect(() => {
    if (!connectionKey || !forgeRpcUrl || !accountId || !communityAddress) return;
    let cancelled = false;
    let pkc: ForgePkc | undefined;
    let community: ForgeCommunity | undefined;
    const open = async () => {
      try {
        const connection = await connectWithAccountKey(forgeRpcUrl, accountId);
        pkc = connection.pkc;
        if (cancelled) {
          await pkc.destroy().catch(() => {});
          return;
        }
        community = await openForgeCommunity(pkc, communityAddress);
        if (cancelled) return;
        communityRef.current = community;
        setResult({ connectionKey, status: 'connected', community: readForgeCommunity(community), challenges: connection.challenges });
      } catch (error) {
        if (!cancelled) setResult({ connectionKey, status: 'failed', error: error instanceof Error ? error.message : String(error) });
      }
    };
    void open();
    return () => {
      cancelled = true;
      if (community && communityRef.current === community) communityRef.current = undefined;
      void pkc?.destroy().catch(() => {});
    };
  }, [connectionKey, forgeRpcUrl, accountId, communityAddress]);

  // A result from an earlier connection (another account or community) does not describe this one.
  const state: ForgeCommunityState = !connectionKey
    ? { status: 'off' }
    : result?.connectionKey !== connectionKey
      ? { status: 'connecting' }
      : result.status === 'connected'
        ? { status: 'connected', community: result.community, challenges: result.challenges }
        : { status: 'failed', error: result.error };

  const edit = async (communityEdit: Record<string, unknown>) => {
    const community = communityRef.current;
    if (!community || !connectionKey || result?.status !== 'connected') throw new Error('not connected to the community host');
    await editForgeCommunity(community, communityEdit);
    setResult({ connectionKey, status: 'connected', community: readForgeCommunity(community), challenges: result.challenges });
  };

  /** Deletes the community from the host and marks it deleted; the anchor key stays in the account. A deleted profile is forgotten. */
  const remove = async () => {
    const community = communityRef.current;
    if (!community || !accountId || !communityAddress) throw new Error('not connected to the community host');
    await deleteForgeCommunity(community);
    await updateForgeHosting(accountId, ({ profile, ...hosting }) => {
      const hosted = hosting.communities[communityAddress];
      const communities = hosted ? { ...hosting.communities, [communityAddress]: { ...hosted, deletedAt: Date.now() } } : hosting.communities;
      return { ...hosting, communities, ...(profile && profile.address !== communityAddress ? { profile } : {}) };
    });
  };

  return { state, edit, remove };
};

/**
 * Creates the account's profile on the host: anchored at the account key, which signs the anchor record here and
 * never reaches the host. The host's client is used for this only.
 */
const createProfileOnForge = async (forgeRpcUrl: string, accountId: string) => {
  const signer = accountsStore.getState().accounts?.[accountId]?.signer;
  if (!signer?.address || !signer.privateKey) throw new Error('account has no signing key');
  const { pkc } = await connectWithAccountKey(forgeRpcUrl, accountId);
  try {
    const { address, start } = await hostCommunityOnForge(pkc, getProfileCreateOptions(signer.address), { address: signer.address, privateKey: signer.privateKey });
    await updateForgeHosting(accountId, (hosting) => ({ ...hosting, profile: { forgeRpcUrl, address, createdAt: Date.now() } }));
    await start();
  } finally {
    await pkc.destroy().catch(() => {});
  }
};

export type ForgeProfileState = { status: 'idle' } | { status: 'creating' } | { status: 'failed'; error: string };

/**
 * The account's profile (BSIP-14) on the default host. It is created only when the user asks, so viewing a page
 * sends the host nothing, and an account that never wants a profile never gets a host account.
 */
export const useForgeProfile = () => {
  const account = useAccount();
  const accountId: string | undefined = account?.id;
  const profile = readForgeHosting(account).profile;
  const createsOnDefaultHost = useCreatesOnDefaultHost();
  const [state, setState] = useState<ForgeProfileState>({ status: 'idle' });

  const create = () => {
    const forgeRpcUrl = getForgeRpcUrl();
    if (!forgeRpcUrl || !accountId || state.status === 'creating') return;
    setState({ status: 'creating' });
    createProfileOnForge(forgeRpcUrl, accountId).then(
      () => setState({ status: 'idle' }),
      (error: unknown) => setState({ status: 'failed', error: toError(error).message }),
    );
  };

  return { profile, canCreate: createsOnDefaultHost && Boolean(accountId) && !profile, state, create };
};
