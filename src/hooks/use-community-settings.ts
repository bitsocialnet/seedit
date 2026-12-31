import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import isEqual from 'lodash/isEqual';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  deleteCommunity,
  useAccount,
  useCommunity,
  useCreateCommunity,
  usePkcRpcSettings,
  usePublishCommunityEdit,
  useSubscribe,
  type PublishCommunityEditOptions,
} from '@bitsocial/bitsocial-react-hooks';
import { hasOwnNode } from '../lib/forge-hosting';
import { getDisplayAddress } from '../lib/utils/address-utils';
import { getChallengesOptions, getDefaultChallengeName } from '../lib/utils/challenge-settings-utils';
import { isValidAppearanceEdit } from '../lib/utils/community-appearance';
import { getCommunityLoadError } from '../lib/utils/community-load-utils';
import { getCommunityPath } from '../lib/utils/community-route-utils';
import { isDirectoryCode } from '../lib/utils/directory-codes';
import type { PostLinkRequirements } from '../lib/utils/post-link-utils';
import { isUserOwnerOrAdmin, type Roles } from '../lib/utils/user-utils';
import { isCommunitySettingsView, isCreateCommunityView } from '../lib/utils/view-utils';
import useCommunitySettingsStore from '../stores/use-community-settings-store';
import { useProfileStore } from '../stores/use-profile-store';
import { useDirectoryRegistry } from './use-directory-registry';
import { useDirectoryList } from './use-directory-list';
import { getCommunityIdentifier } from './use-community-identifier';
import { useForgeCommunity, useForgeHosting } from './use-forge-hosting';
import useResolvedCommunityRoute from './use-resolved-community-route';
import { getActiveAccount, useRequireSignIn, useSignIn } from './use-sign-in';

const isDesktopRpc = (urls: unknown) => Array.isArray(urls) && urls.length === 1 && urls[0] === 'ws://localhost:9138';

/** Match both the desktop bridge and the actual local edit route. A custom RPC can belong to someone else. */
const runsOnDesktop = (account: Record<string, any> | undefined, address?: string, publicKey?: string): boolean => {
  if (!account?.id || !address || !publicKey || window.electronApi?.isElectron !== true) return false;
  if (!isDesktopRpc(window.defaultPkcOptions?.pkcRpcClientsOptions) || !isDesktopRpc(account.pkcOptions?.pkcRpcClientsOptions)) return false;
  if (!isDesktopRpc(Object.keys(account.pkc?.clients?.pkcRpcClients ?? {}))) return false;
  const entries = account.pkc?.communities;
  return Array.isArray(entries) && entries.some((entry) => entry?.address === address && entry.publicKey === publicKey);
};

// The node replaces suggested as a unit. Follow changes on the node except for fields the owner edited or cleared.
const refreshSuggested = (
  previous: Record<string, unknown> = {},
  draft: Record<string, unknown> = {},
  latest: Record<string, unknown> = {},
  edited?: ReadonlyMap<string, symbol>,
) => {
  const keys = new Set([...Object.keys(draft), ...Object.keys(latest)]);
  return Object.fromEntries(
    [...keys].flatMap((key) => {
      const source = edited?.has(key) || !isEqual(draft[key], previous[key]) ? draft : latest;
      return Object.hasOwn(source, key) ? [[key, source[key]]] : [];
    }),
  );
};

/** A features edit replaces the entire object. Apply only changed fields to the latest record. */
const withPostFeatures = (features: Record<string, unknown> | undefined, limit: number | undefined, links: PostLinkRequirements | undefined) => {
  const nextFeatures = { ...features };
  if (limit !== undefined) {
    if (limit > 0) nextFeatures.maxPostGalleryItems = limit;
    else delete nextFeatures.maxPostGalleryItems;
  }
  if (links?.requirePostLinkIsMedia !== undefined) {
    if (links.requirePostLinkIsMedia) nextFeatures.requirePostLinkIsMedia = true;
    else delete nextFeatures.requirePostLinkIsMedia;
  }
  if (links?.requirePostLinkIsMedia || links?.requirePostLink) nextFeatures.requirePostLink = true;
  else if (links?.requirePostLink === false) delete nextFeatures.requirePostLink;
  return nextFeatures;
};

const toError = (caught: unknown) => (caught instanceof Error ? caught : new Error(String(caught)));

/** What save and create resolve when the account has to sign in first: nothing was published, and sign-up is open. */
export class SignInRequiredError extends Error {
  constructor() {
    super('sign up or log in to publish');
    this.name = 'SignInRequiredError';
  }
}

/** The owner declined a change that requires confirmation. Nothing was published. */
export class SaveCancelledError extends Error {
  constructor() {
    super('save cancelled');
    this.name = 'SaveCancelledError';
  }
}

export type CreatedCommunity = { address: string; directoryCode: string; startError?: string };

/** Whether a new community can be created: on the account's node, or on the default host once it is reached. */
export type CreateStatus = 'sign-in' | 'ready' | 'connecting' | 'failed' | 'unavailable';

/** An edit's address renames the community, so it is sent only when the draft changes the address the community has now. */
const withoutUnchangedAddress = ({ address, ...edit }: PublishCommunityEditOptions, currentAddress: string | undefined): PublishCommunityEditOptions =>
  address && address !== currentAddress ? { ...edit, address } : edit;

const isName = (address: unknown): address is string => typeof address === 'string' && address.includes('.');

/**
 * Whether saving replaces the community's name with another one. Posts are signed for the name they were made under, so
 * the community then hides them. A first name, or going back to the public key, hides nothing.
 */
const replacesName = (address: unknown, newAddress: unknown) => isName(address) && isName(newAddress) && address !== newAddress;

type HostState = { status: string; error?: string };
const getCreateStatus = (defaultHostStatus: string, isConnectedToRpc: boolean): CreateStatus => {
  if (defaultHostStatus === 'off') return isConnectedToRpc ? 'ready' : 'unavailable';
  return defaultHostStatus === 'connected' ? 'ready' : (defaultHostStatus as CreateStatus);
};

/**
 * The node the page creates the community on or reads its private settings from: the default host when it creates the
 * community or runs it for the account, otherwise the account's own node.
 */
const useSettingsHost = ({ isCreating, isEditing, communityAddress }: { isCreating: boolean; isEditing: boolean; communityAddress: string | undefined }) => {
  const { pkcRpcSettings, state: rpcState } = usePkcRpcSettings();
  const isConnectedToRpc = rpcState === 'connected';
  const { available, signedIn } = useSignIn();
  const createsOnDefaultHost = isCreating && available;
  const defaultHost = useForgeHosting(createsOnDefaultHost && signedIn);
  const hostedCommunity = useForgeCommunity(isEditing ? communityAddress : undefined);
  const hosted = hostedCommunity.state.status === 'connected' ? hostedCommunity.state : undefined;
  const defaultHostChallenges = defaultHost.state.status === 'connected' ? defaultHost.state.challenges : undefined;
  const failed = [defaultHost.state, hostedCommunity.state].find((state: HostState) => state.status === 'failed') as HostState | undefined;

  return {
    isConnectedToRpc,
    defaultHost,
    createsOnDefaultHost,
    hostedCommunity,
    hosted,
    isWaitingForHostedCommunity: hostedCommunity.state.status === 'connecting',
    createStatus: createsOnDefaultHost && !signedIn ? 'sign-in' : getCreateStatus(defaultHost.state.status, isConnectedToRpc),
    /** The challenges the node offers. */
    challengesSettings: createsOnDefaultHost ? defaultHostChallenges : (hosted?.challenges ?? pkcRpcSettings?.challenges),
    /** Why the default host could not be reached, for creating or for editing a community it runs. */
    hostError: failed?.error,
  };
};

/**
 * A community's settings draft, kept in the community settings store, and the actions that save, create or delete it; both
 * interfaces' community settings and creation pages use it. On /communities/create the draft is a new community owned by
 * the account; elsewhere it is the route's community, loaded once it arrives.
 *
 * Without a node of the account's own, a new community is created on the default host, and a community the default host
 * runs for the account is read and edited there, the only node with its private settings.
 */
const useCommunitySettings = ({ onCreated }: { onCreated?: (address: string) => void } = {}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const pathname = useLocation().pathname.replace(/\/+$/, '');
  const isJsonEditor = pathname.toLowerCase().endsWith('/settings/editor');
  const params = useParams();
  const isCreating = isCreateCommunityView(pathname);
  const isEditing = isCommunitySettingsView(pathname, params);

  const { communityAddress } = useResolvedCommunityRoute();
  const identifier = getCommunityIdentifier(communityAddress);
  const community = useCommunity(identifier ? { community: identifier } : undefined);
  // Named routes can change. Forge keeps the credential and backup under the anchor key.
  const forgeAddress = identifier?.publicKey ?? community?.publicKey ?? communityAddress;
  const { isConnectedToRpc, defaultHost, createsOnDefaultHost, hostedCommunity, hosted, isWaitingForHostedCommunity, createStatus, challengesSettings, hostError } =
    useSettingsHost({ isCreating, isEditing, communityAddress: forgeAddress });
  // The hosting node's copy carries the private settings, and is current before the community reaches the network.
  const { address, challenges, createdAt, description, features, rules, settings, suggested, roles, title } = hosted?.community ?? community ?? {};
  const hasLoaded = Boolean(createdAt) && !isWaitingForHostedCommunity;

  const account = useAccount();
  const requireSignIn = useRequireSignIn();
  const challengeNames = useMemo(() => Object.keys(challengesSettings ?? {}), [challengesSettings]);

  const isOwnerOrAdmin = isUserOwnerOrAdmin(roles, account?.author?.address);
  // Settings are readable only on the node that runs the community; owners and admins can still edit the public fields.
  const isReadOnly = (!settings && isEditing && !isOwnerOrAdmin) || (isCreating && createStatus !== 'ready');
  // Challenges live in the private settings, which only the community's own node can read or write.
  const isChallengesReadOnly = !isCreating && !(settings && (isConnectedToRpc || hosted));
  const canFetchThumbnails = Boolean(
    isEditing &&
    hasLoaded &&
    isConnectedToRpc &&
    hostedCommunity.state.status === 'off' &&
    settings &&
    isOwnerOrAdmin &&
    (communityAddress === address || communityAddress === community?.publicKey) &&
    runsOnDesktop(account, address, community?.publicKey),
  );

  const publishOptions = useCommunitySettingsStore((state) => state.publishCommunityEditOptions);
  const setDraft = useCommunitySettingsStore((state) => state.setCommunitySettingsStore);
  const resetDraft = useCommunitySettingsStore((state) => state.resetCommunitySettingsStore);

  // A new community starts empty, owned by the account and guarded by the default challenge, unless the store, which
  // outlives these pages, already holds a create draft.
  const hasSetDefaultChallenge = useRef(false);
  useEffect(() => {
    const ownerAddress = account?.author?.address;
    if (!isCreating || !ownerAddress || createStatus === 'sign-in') return;
    if (useCommunitySettingsStore.getState().createDraftOwner !== ownerAddress) {
      hasSetDefaultChallenge.current = false;
      resetDraft();
      setDraft({
        title: '',
        description: '',
        suggested: {},
        rules: [],
        roles: { [ownerAddress]: { role: 'owner' } } as Roles,
        settings: {},
        challenges: [],
        createDraftOwner: ownerAddress,
      });
    }
    const draftSettings = useCommunitySettingsStore.getState().settings;
    if (hasSetDefaultChallenge.current || !challengesSettings || draftSettings?.challenges?.length) return;
    const name = getDefaultChallengeName(challengesSettings);
    if (!challengesSettings[name]) return;
    setDraft({ settings: { ...draftSettings, challenges: [{ name, options: getChallengesOptions(challengesSettings)[name] || {} }] } });
    hasSetDefaultChallenge.current = true;
  }, [isCreating, account, createStatus, challengesSettings, resetDraft, setDraft]);

  // An existing community's draft starts from its loaded settings, and is kept while the same community stays open. If the
  // community is renamed meanwhile, an address the owner has not changed follows it.
  useEffect(() => {
    if (isCreating || !hasLoaded) return;
    const draft = useCommunitySettingsStore.getState();
    if (draft.communityAddress === communityAddress) {
      // The JSON editor shows and submits the whole document. Never rewrite its text as the owner types.
      if (!isJsonEditor && !isEqual(draft.recordSuggested, suggested)) {
        const updated = refreshSuggested(draft.recordSuggested, draft.suggested, suggested, draft.editedAppearance);
        // setDraft skips undefined values, but removing all suggestions must also clear the comparison record.
        useCommunitySettingsStore.setState({ recordSuggested: suggested });
        if (!isEqual(updated, draft.suggested)) setDraft({ suggested: updated });
      }
      if (draft.recordAddress === address) return;
      if (draft.address === draft.currentAddress && draft.address !== address) setDraft({ address });
      useCommunitySettingsStore.setState({ currentAddress: address, recordAddress: address });
      return;
    }
    resetDraft();
    setDraft({
      title: title ?? '',
      description: description ?? '',
      address,
      suggested: suggested ?? {},
      recordSuggested: suggested,
      rules: rules ?? [],
      roles: roles ?? {},
      settings: settings ?? {},
      challenges: challenges ?? [],
      communityAddress,
      currentAddress: address,
      recordAddress: address,
    });
  }, [isCreating, hasLoaded, communityAddress, isJsonEditor, title, description, address, suggested, rules, roles, settings, challenges, resetDraft, setDraft]);

  // the hooks catch save and create errors and report them only through onError and a later render, so the actions
  // read the outcome of the call they awaited from this ref
  const actionErrorRef = useRef<Error | undefined>(undefined);
  const draftGalleryLimit = useCommunitySettingsStore((state) => state.maxPostGalleryItems);
  const draftPostLinks = useCommunitySettingsStore((state) => state.postLinkRequirements);
  const { codes } = useDirectoryRegistry();
  const requestedCode = useCommunitySettingsStore((state) => state.proposedDirectory);
  const directoryCode = isCreating && isDirectoryCode(requestedCode, codes) ? requestedCode : '';
  const directory = useDirectoryList(directoryCode);
  // Include the displayed baseline only in the new community. Switching back to custom leaves the user's own rules intact.
  const directoryRules = directory.list?.rules;
  const draftOptions = {
    ...publishOptions,
    ...(directoryRules?.length && { rules: [...new Set([...directoryRules, ...(publishOptions.rules ?? [])])] }),
    ...((draftGalleryLimit !== undefined || draftPostLinks) && { features: withPostFeatures(features, draftGalleryLimit, draftPostLinks) }),
  };
  const onError = (actionError: Error) => {
    actionErrorRef.current = actionError;
  };
  const currentAddress = useCommunitySettingsStore((state) => state.currentAddress);
  const editedAppearance = useCommunitySettingsStore((state) => state.editedAppearance);
  // The local editor matches the hosting node's address, even when the route and draft use its public key.
  const draftEdit = withoutUnchangedAddress(draftOptions, currentAddress);
  const edit = canFetchThumbnails && draftEdit.communityAddress === communityAddress ? { ...draftEdit, communityAddress: address } : draftEdit;
  // Not through setDraft: that rebuilds the publish options, which the page compares to tell whether the draft is saved.
  // The draft can belong to another community by now, if one was opened during the save.
  const recordAcceptedEdit = () => {
    const draft = useCommunitySettingsStore.getState();
    if (draft.communityAddress !== communityAddress) return;
    if (edit.address) useCommunitySettingsStore.setState({ currentAddress: edit.address });
    // A verification may arrive after further edits. Only the exact field revisions accepted by this save can follow the node again.
    if (!editedAppearance || !draft.editedAppearance) return;
    const pending = new Map(draft.editedAppearance);
    for (const [field, revision] of editedAppearance) {
      if (pending.get(field) === revision) pending.delete(field);
    }
    if (pending.size !== draft.editedAppearance.size) useCommunitySettingsStore.setState({ editedAppearance: pending.size ? pending : undefined });
  };
  // Publishing resolves once the edit is sent; the community accepts or rejects it later, in a challenge verification.
  const onChallengeVerification = async ({ challengeSuccess }: { challengeSuccess?: boolean }) => {
    if (challengeSuccess) recordAcceptedEdit();
  };
  const { error: publishError, publishCommunityEdit } = usePublishCommunityEdit({ ...edit, onError, onChallengeVerification });
  const { error: createError, createdCommunity, createCommunity } = useCreateCommunity({ ...draftOptions, onError });
  const [hostCreated, setHostCreated] = useState<{ address: string; startError?: string }>();
  const [submitted, setSubmitted] = useState<{ owner: string; directoryCode: string }>();
  // A late creation result belongs to the account that submitted it, even if another account has since signed in.
  const createdAddress = submitted && submitted.owner === account?.author?.address ? (createdCommunity?.address ?? hostCreated?.address) : undefined;
  const creationResult: CreatedCommunity | undefined =
    createdAddress && submitted && (submitted.directoryCode || hostCreated?.startError)
      ? { address: createdAddress, directoryCode: submitted.directoryCode, startError: hostCreated?.startError }
      : undefined;
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<Error | undefined>(publishError || createError);

  // Publishing reports failures through the hooks' error state, so each new one is shown; the actions clear or replace it.
  const [previousHookErrors, setPreviousHookErrors] = useState({ publishError, createError });
  if (previousHookErrors.publishError !== publishError || previousHookErrors.createError !== createError) {
    setPreviousHookErrors({ publishError, createError });
    if (publishError || createError) setError(publishError || createError);
  }

  const validateAppearance = () => {
    // The JSON editor supports arbitrary protocol values. Restrict only edits made in the ordinary settings forms.
    if (isJsonEditor || suggested?.uiType === 'author' || isValidAppearanceEdit(publishOptions.suggested, suggested)) return;
    const invalid = new Error(t('community_appearance_format'));
    setError(invalid);
    return invalid;
  };

  /**
   * Publishes the draft after confirming a name replacement or new thumbnail requests. Resolves
   * the error it failed with, if any, SignInRequiredError or SaveCancelledError.
   */
  const save = async (): Promise<Error | undefined> => {
    if (!requireSignIn()) return new SignInRequiredError();
    const invalid = validateAppearance();
    if (invalid) return invalid;
    const newAddress = edit.address;
    if (
      replacesName(currentAddress, newAddress) &&
      !window.confirm(t('change_address_confirm', { oldAddress: currentAddress, newAddress, interpolation: { escapeValue: false } }))
    )
      return new SaveCancelledError();
    // Both the checkbox and JSON editor write the draft. Check consent and the active node at the point of saving.
    // The node replaces settings wholesale. A replacement without the flag disables requests.
    const newRequests = settings?.fetchThumbnailUrls !== true || edit.settings?.fetchThumbnailUrlsProxyUrl !== settings.fetchThumbnailUrlsProxyUrl;
    if (edit.settings?.fetchThumbnailUrls === true && (canFetchThumbnails || newRequests)) {
      const current = canFetchThumbnails ? getActiveAccount() : undefined;
      if (
        draftEdit.communityAddress !== communityAddress ||
        !current ||
        current.id !== account?.id ||
        current.pkc !== account?.pkc ||
        !isUserOwnerOrAdmin(roles, current.author?.address) ||
        !runsOnDesktop(current, edit.communityAddress, community?.publicKey)
      ) {
        const unavailable = new Error(t('community_thumbnail_local_only'));
        setError(unavailable);
        return unavailable;
      }
      if (newRequests && !window.confirm(t('community_thumbnail_warning'))) return new SaveCancelledError();
    }
    setIsSaving(true);
    setError(undefined);
    actionErrorRef.current = undefined;
    const publishToHost = async () => {
      const { communityAddress: _route, ...hostEdit } = edit;
      const edited = await hostedCommunity.edit(hostEdit);
      // A host that does not support address changes ignores them without an error.
      if (newAddress && edited.address !== newAddress) throw new Error(t('address_change_ignored'));
      recordAcceptedEdit();
    };
    const publish = hosted ? publishToHost : publishCommunityEdit;
    try {
      await publish();
    } catch (caught) {
      actionErrorRef.current = toError(caught);
    }
    // onError may have set it during the await
    const saveError = actionErrorRef.current;
    if (saveError) setError(saveError);
    setIsSaving(false);
    return saveError;
  };

  const createDelegated = async () => {
    const { communityAddress: _target, address: _address, ...createOptions } = draftOptions as Record<string, unknown>;
    const created = createsOnDefaultHost ? await defaultHost.createCommunity(createOptions) : await defaultHost.createCommunity(createOptions, true);
    // Starting can fail after the host has allocated a slot. Keep the address and offer management instead of a duplicate creation.
    try {
      await created.start();
      setHostCreated({ address: created.address });
    } catch (caught) {
      setHostCreated({ address: created.address, startError: toError(caught).message });
    }
  };

  /**
   * Creates the draft as a new community on the default host or the connected node; the new community then opens. Resolves
   * the error it failed with, if any, or SignInRequiredError.
   */
  const create = async (): Promise<Error | undefined> => {
    if (!requireSignIn()) return new SignInRequiredError();
    const owner = account?.author?.address;
    if (!owner || isSaving || creationResult || (directoryCode && !directory.list)) return;
    const invalid = validateAppearance();
    if (invalid) return invalid;
    setSubmitted({ owner, directoryCode });
    setHostCreated(undefined);
    setIsSaving(true);
    setError(undefined);
    actionErrorRef.current = undefined;
    const createHere = createsOnDefaultHost || hasOwnNode(account) ? createDelegated : createCommunity;
    try {
      await createHere();
    } catch (caught) {
      actionErrorRef.current = toError(caught);
    }
    // onError may have set it during the await
    const createError = actionErrorRef.current;
    if (createError) setError(createError);
    setIsSaving(false);
    return createError;
  };

  const { subscribe } = useSubscribe({ communityAddress: createdAddress });
  const openCreatedCommunity = useEffectEvent((newAddress: string) => {
    if (account) void subscribe();
    resetDraft();
    if (!creationResult) {
      onCreated?.(newAddress);
      navigate(getCommunityPath(newAddress));
    }
  });
  useEffect(() => {
    if (createdAddress) openCreatedCommunity(createdAddress);
  }, [createdAddress]);

  /** Deletes the community from the node after two confirmations; resolves whether it is gone, and why not if it failed. */
  const remove = async (): Promise<{ deleted: boolean; error?: Error }> => {
    if (!communityAddress || !requireSignIn()) return { deleted: false };
    const label = `s/${getDisplayAddress(community?.shortAddress || '')}`;
    if (!window.confirm(t('delete_confirm', { value: label, interpolation: { escapeValue: false } })) || !window.confirm(t('double_confirm'))) return { deleted: false };
    setIsDeleting(true);
    setError(undefined);
    let result: { deleted: boolean; error?: Error } = { deleted: true };
    const deleteHere = hosted ? hostedCommunity.remove : () => deleteCommunity(communityAddress);
    try {
      await deleteHere();
      if (!hosted && suggested?.uiType === 'author' && useProfileStore.getState().profiles[communityAddress]?.local) {
        useProfileStore.getState().update(communityAddress, { local: false });
      }
    } catch (caught) {
      result = { deleted: false, error: toError(caught) };
      setError(result.error);
    }
    setIsDeleting(false);
    return result;
  };

  return {
    community,
    communityAddress,
    forgeAddress,
    features,
    hasLoaded,
    /** Why the community has not loaded; pkc-js keeps retrying, so a failed first load reports its last retry's error. */
    loadError: getCommunityLoadError(community),
    /** The community's first load failed for good. */
    hasFailedToLoad: community?.state === 'failed',
    isCreating,
    createsOnDefaultHost,
    creationResult,
    directoryChoice: {
      codes,
      directoryCode,
      directory,
      select: (proposedDirectory: string) => setDraft({ proposedDirectory }),
      disabled: isSaving,
    },
    waitingForDirectory: Boolean(directoryCode && !directory.list),
    isAuthorProfile: !isCreating && suggested?.uiType === 'author',
    isConnectedToRpc,
    createStatus,
    hostError,
    /** The account's node runs this community, so its private settings are readable. */
    isHostedHere: Boolean(community?.settings),
    isOwnerOrAdmin,
    isReadOnly,
    isChallengesReadOnly,
    canFetchThumbnails,
    challengeNames,
    challengesSettings,
    isSaving,
    isDeleting,
    error,
    save,
    create,
    remove,
  };
};

export default useCommunitySettings;
