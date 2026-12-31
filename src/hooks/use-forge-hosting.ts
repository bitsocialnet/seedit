import { useEffect, useRef, useState } from 'react';
import { setAccount, useAccount } from '@bitsocial/bitsocial-react-hooks';
import accountsStore from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js';
import {
  connectToForge,
  ForgeClaimFailure,
  deleteForgeCommunity,
  editForgeCommunity,
  getForgeRpcUrl,
  hasOwnNode,
  getForgeRpcUrlFor,
  ensureHostedProfile,
  isAccountProfile,
  hostCommunityOnForge,
  openForgeCommunity,
  readCommunityKeyBackup,
  readForgeCommunity,
  readForgeHosting,
  toError,
} from '../lib/forge-hosting';
import { queueAccountWrite } from '../stores/forge-account-write';
import { useHasLocalProfile } from '../stores/use-profile-store';
import type { ForgeChallenges, ForgeCommunity, ForgeHosting, ForgePkc } from '../lib/forge-hosting';

// Writes to the latest stored account, so saving after an await cannot undo another edit.
export const updateForgeHosting = async (accountId: string, update: (hosting: ForgeHosting) => ForgeHosting) =>
  queueAccountWrite(async () => {
    const account = accountsStore.getState().accounts?.[accountId];
    if (!account) throw new Error('account not found');
    await setAccount({ ...account, forgeHosting: update(readForgeHosting(account)) } as Parameters<typeof setAccount>[0]);
  });

export const restoreCommunityKey = async (accountId: string, address: string, file: File) => {
  const anchorPrivateKey = await readCommunityKeyBackup(address, await file.text());
  await updateForgeHosting(accountId, (hosting) => {
    const hosted = hosting.communities[address];
    if (accountsStore.getState().activeAccountId !== accountId || !hosted || hosted.deletedAt || hosted.anchorPrivateKey) {
      throw new Error('The selected account or community changed');
    }
    return { ...hosting, communities: { ...hosting.communities, [address]: { ...hosted, anchorPrivateKey } } };
  });
};

/**
 * Connects with the credential the account got when it signed up or logged in (use-sign-in). Seedit no longer asks
 * the host for a credential on its own: only signed-in accounts reach the host, so it cannot be used to mint profiles.
 */
const connectWithAccountKey = async (forgeRpcUrl: string, accountId: string) => {
  const account = accountsStore.getState().accounts?.[accountId];
  const { signedIn, authKeys } = readForgeHosting(account);
  if (signedIn && signedIn.service.node !== forgeRpcUrl) throw new Error('Wrong hosting service');
  const authKey = authKeys[forgeRpcUrl];
  if (!authKey) throw new Error('log in to use the community host');
  return connectToForge(forgeRpcUrl, authKey);
};

// An account service may offer no hosting, or advertise a node unrelated to its API.
const nodeForAccount = (account: object | undefined) => {
  const { signedIn, imported, deviceOnly } = readForgeHosting(account);
  if (imported || deviceOnly) return undefined;
  return signedIn ? signedIn.service.node : getForgeRpcUrl();
};

/**
 * Whether new communities go to the default host. They do without asking, also from the desktop app, whose own node
 * goes offline with the computer. Someone who set an RPC address meant their own node, so a node that fails must not
 * send their community elsewhere.
 */
export const useCreatesOnDefaultHost = () => {
  const account = useAccount();
  const localProfile = useHasLocalProfile(account);
  return !localProfile && !hasOwnNode(account) && Boolean(nodeForAccount(account));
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
  const forgeRpcUrl = nodeForAccount(account);
  const session = readForgeHosting(account).signedIn?.signedInAt;
  const connectionKey = enabled && forgeRpcUrl && accountId ? `${forgeRpcUrl} ${accountId} ${session}` : undefined;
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
  const createCommunity = async (createOptions: Record<string, unknown>, onOwnNode = false) => {
    const pkc = onOwnNode ? account?.pkc : pkcRef.current;
    if (!pkc || (!onOwnNode && !forgeRpcUrl) || !accountId) throw new Error('not connected to the community host');
    const anchorSigner = await pkc.createSigner();
    // Saved before the host sees the community, so the key that owns its address survives a closed tab.
    await updateForgeHosting(accountId, (hosting) => ({
      ...hosting,
      communities: {
        ...hosting.communities,
        [anchorSigner.address]: { ...(!onOwnNode && { forgeRpcUrl }), anchorPrivateKey: anchorSigner.privateKey, createdAt: Date.now() },
      },
    }));
    try {
      return await hostCommunityOnForge(pkc, createOptions, anchorSigner);
    } catch (error) {
      if (error instanceof ForgeClaimFailure) {
        await updateForgeHosting(accountId, (hosting) => {
          const saved = hosting.communities[anchorSigner.address];
          if (!saved || saved.anchorPrivateKey !== anchorSigner.privateKey || saved.deletedAt) return hosting;
          const communities = { ...hosting.communities };
          if (error.outcome === 'refused') delete communities[anchorSigner.address];
          else communities[anchorSigner.address] = { ...saved, deletedAt: Date.now() };
          return { ...hosting, communities };
        });
      }
      throw error;
    }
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
  const session = readForgeHosting(account).signedIn?.signedInAt;
  const connectionKey = forgeRpcUrl && accountId && communityAddress ? `${forgeRpcUrl} ${accountId} ${communityAddress} ${session}` : undefined;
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

  /** Edits the community on the host; resolves the community as the host has it afterwards. */
  const edit = async (communityEdit: Record<string, unknown>) => {
    const community = communityRef.current;
    if (!community || !connectionKey || result?.status !== 'connected') throw new Error('not connected to the community host');
    await editForgeCommunity(community, communityEdit);
    setResult({ connectionKey, status: 'connected', community: readForgeCommunity(community), challenges: result.challenges });
    return community;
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
export const createProfileOnForge = async (forgeRpcUrl: string, accountId: string, title?: string, checkHistory = false) => {
  const signer = accountsStore.getState().accounts?.[accountId]?.signer;
  if (!signer?.address || !signer.privateKey) throw new Error('account has no signing key');
  const authKey = readForgeHosting(accountsStore.getState().accounts?.[accountId]).authKeys[forgeRpcUrl];
  const { pkc } = await connectWithAccountKey(forgeRpcUrl, accountId);
  try {
    const address = signer.address;
    await ensureHostedProfile(pkc, { address, privateKey: signer.privateKey }, title, { checkHistory });
    await updateForgeHosting(accountId, (hosting) => {
      if (hosting.authKeys[forgeRpcUrl] !== authKey) return hosting;
      return { ...hosting, profile: { forgeRpcUrl, address, createdAt: Date.now() } };
    });
  } finally {
    await pkc.destroy().catch(() => {});
  }
};

export type ForgeProfileState = { status: 'idle' } | { status: 'creating' } | { status: 'failed'; error: string };

// A second client can create the profile after login. Only watch the signed-in owner's list
// while the creation prompt is mounted. A list entry alone does not prove BSIP-14 ownership.
const watchForHostedProfile = (accountId: string, address: string, forgeRpcUrl: string, authKey: string) => {
  let closed = false;
  let client: ForgePkc | undefined;
  let checking = false;
  const running = () => client?.communities.some((entry) => entry.publicKey === address && entry.started);
  const verify = async (pkc: ForgePkc) => {
    const candidate = await openForgeCommunity(pkc, address);
    if (!isAccountProfile(candidate, address) || !candidate.started) return;
    await queueAccountWrite(async () => {
      const account = accountsStore.getState().accounts?.[accountId];
      const hosting = readForgeHosting(account);
      if (closed || !running() || hosting.profile || account?.signer?.address !== address) return;
      if (hosting.signedIn?.service.node !== forgeRpcUrl || hosting.authKeys[forgeRpcUrl] !== authKey) return;
      const title = candidate.title?.trim();
      await setAccount({
        ...account,
        ...(title && !account.author?.displayName ? { author: { ...account.author, displayName: title } } : {}),
        forgeHosting: { ...hosting, profile: { address, forgeRpcUrl, createdAt: Date.now() } },
      } as Parameters<typeof setAccount>[0]);
    });
  };
  const onChange = () => {
    if (!client || checking || !running()) return;
    checking = true;
    void verify(client)
      .catch(() => {})
      .finally(() => {
        checking = false;
      });
  };
  // The first list can arrive before the connection's settings. Check both the snapshot and later events.
  void connectToForge(forgeRpcUrl, authKey)
    .then(({ pkc }) => {
      if (closed) return pkc.destroy();
      client = pkc;
      client.on('communitieschange', onChange);
      onChange();
    })
    .catch(() => {});
  return () => {
    closed = true;
    client?.removeListener('communitieschange', onChange);
    void client?.destroy().catch(() => {});
  };
};

/** Viewing a profile never creates or starts one. Guest and self-hosted accounts stay off the default host. */
export const useForgeProfile = () => {
  const account = useAccount();
  const accountId: string | undefined = account?.id;
  const address = account?.signer?.address;
  const { profile, signedIn, authKeys } = readForgeHosting(account);
  const createsOnDefaultHost = useCreatesOnDefaultHost();
  const node = createsOnDefaultHost && !profile ? signedIn?.service.node : undefined;
  const authKey = node && authKeys[node];
  useEffect(() => {
    if (accountId && address && node && authKey) return watchForHostedProfile(accountId, address, node, authKey);
  }, [accountId, address, node, authKey]);

  const [state, setState] = useState<ForgeProfileState>({ status: 'idle' });

  const create = () => {
    const forgeRpcUrl = nodeForAccount(account);
    if (!forgeRpcUrl || !accountId || state.status === 'creating') return;
    setState({ status: 'creating' });
    // The profile's title is the name it shows, the one chosen at sign-up.
    const displayName = typeof account?.author?.displayName === 'string' ? account.author.displayName.trim() : '';
    createProfileOnForge(forgeRpcUrl, accountId, displayName || undefined, true).then(
      () => setState({ status: 'idle' }),
      (error: unknown) => setState({ status: 'failed', error: toError(error).message }),
    );
  };

  return { profile, canCreate: createsOnDefaultHost && Boolean(accountId) && !profile, state, create };
};
