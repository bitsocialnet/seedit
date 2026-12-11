import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  deleteCommunity,
  useAccount,
  useCommunity,
  useCreateCommunity,
  usePkcRpcSettings,
  usePublishCommunityEdit,
  useSubscribe,
} from '@bitsocial/bitsocial-react-hooks';
import { getDisplayAddress } from '../lib/utils/address-utils';
import { getChallengesOptions, getDefaultChallengeName } from '../lib/utils/challenge-settings-utils';
import { getCommunityLoadError } from '../lib/utils/community-load-utils';
import { getCommunityPath } from '../lib/utils/community-route-utils';
import { isUserOwnerOrAdmin, type Roles } from '../lib/utils/user-utils';
import { isCommunitySettingsView, isCreateCommunityView } from '../lib/utils/view-utils';
import useCommunitySettingsStore from '../stores/use-community-settings-store';
import { getCommunityIdentifier } from './use-community-identifier';
import { useCreatesOnDefaultHost, useForgeCommunity, useForgeHosting } from './use-forge-hosting';
import useResolvedCommunityRoute from './use-resolved-community-route';
import { useRequireSignIn } from './use-sign-in';

/** The community's features with its post gallery limit set; 0 removes the key, which pkc-js reads as galleries off. */
const withMaxPostGalleryItems = (features: Record<string, unknown> | undefined, limit: number) => {
  const nextFeatures = { ...features };
  if (limit > 0) nextFeatures.maxPostGalleryItems = limit;
  else delete nextFeatures.maxPostGalleryItems;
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

/** Whether a new community can be created: on the account's node, or on the default host once it is reached. */
export type CreateStatus = 'ready' | 'connecting' | 'failed' | 'unavailable';

/** The draft as a community edit for the hosting node; the address is sent only when the owner changed it. */
const toHostEdit = ({ communityAddress, address, ...edit }: Record<string, unknown>) => (address && address !== communityAddress ? { ...edit, address } : edit);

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
  const createsOnDefaultHost = useCreatesOnDefaultHost();
  const defaultHost = useForgeHosting(isCreating && createsOnDefaultHost);
  const hostedCommunity = useForgeCommunity(isEditing ? communityAddress : undefined);
  const hosted = hostedCommunity.state.status === 'connected' ? hostedCommunity.state : undefined;
  const createsOnDefaultHostNow = defaultHost.state.status !== 'off';
  const defaultHostChallenges = defaultHost.state.status === 'connected' ? defaultHost.state.challenges : undefined;
  const failed = [defaultHost.state, hostedCommunity.state].find((state: HostState) => state.status === 'failed') as HostState | undefined;

  return {
    isConnectedToRpc,
    defaultHost,
    createsOnDefaultHost: createsOnDefaultHostNow,
    hostedCommunity,
    hosted,
    isWaitingForHostedCommunity: hostedCommunity.state.status === 'connecting',
    createStatus: getCreateStatus(defaultHost.state.status, isConnectedToRpc),
    /** The challenges the node offers. */
    challengesSettings: createsOnDefaultHostNow ? defaultHostChallenges : (hosted?.challenges ?? pkcRpcSettings?.challenges),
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
  const { pathname } = useLocation();
  const params = useParams();
  const isCreating = isCreateCommunityView(pathname);
  const isEditing = isCommunitySettingsView(pathname, params);

  const { communityAddress } = useResolvedCommunityRoute();
  const community = useCommunity(communityAddress ? { community: getCommunityIdentifier(communityAddress) } : undefined);
  const { isConnectedToRpc, defaultHost, createsOnDefaultHost, hostedCommunity, hosted, isWaitingForHostedCommunity, createStatus, challengesSettings, hostError } =
    useSettingsHost({ isCreating, isEditing, communityAddress });
  // The hosting node's copy carries the private settings, and is current before the community reaches the network.
  const { address, challenges, createdAt, description, features, rules, settings, suggested, roles, title } = hosted?.community ?? community ?? {};
  const hasLoaded = Boolean(createdAt) && !isWaitingForHostedCommunity;

  const account = useAccount();
  const requireSignIn = useRequireSignIn();
  const challengeNames = Object.keys(challengesSettings ?? {});

  const isOwnerOrAdmin = isUserOwnerOrAdmin(roles, account?.author?.address);
  // Settings are readable only on the node that runs the community; owners and admins can still edit the public fields.
  const isReadOnly = (!settings && isEditing && !isOwnerOrAdmin) || (isCreating && createStatus !== 'ready');
  // Challenges live in the private settings, which only the community's own node can read or write.
  const isChallengesReadOnly = !isCreating && !(settings && (isConnectedToRpc || hosted));

  const publishOptions = useCommunitySettingsStore((state) => state.publishCommunityEditOptions);
  const setDraft = useCommunitySettingsStore((state) => state.setCommunitySettingsStore);
  const resetDraft = useCommunitySettingsStore((state) => state.resetCommunitySettingsStore);

  // A new community starts empty, owned by the account and guarded by the default challenge, unless the store, which
  // outlives these pages, already holds a create draft.
  const hasSetDefaultChallenge = useRef(false);
  useEffect(() => {
    if (!isCreating || !account) return;
    if (!useCommunitySettingsStore.getState().isCreateDraft) {
      const ownerAddress = account.author?.address;
      resetDraft();
      setDraft({
        title: '',
        description: '',
        suggested: {},
        rules: [],
        roles: (ownerAddress ? { [ownerAddress]: { role: 'owner' } } : {}) as Roles,
        settings: {},
        challenges: [],
        isCreateDraft: true,
      });
    }
    const draftSettings = useCommunitySettingsStore.getState().settings;
    if (hasSetDefaultChallenge.current || !challengesSettings || draftSettings?.challenges?.length) return;
    const name = getDefaultChallengeName(challengesSettings);
    if (!challengesSettings[name]) return;
    setDraft({ settings: { ...draftSettings, challenges: [{ name, options: getChallengesOptions(challengesSettings)[name] || {} }] } });
    hasSetDefaultChallenge.current = true;
  }, [isCreating, account, challengesSettings, resetDraft, setDraft]);

  // An existing community's draft starts from its loaded settings, and is kept while the same community stays open.
  useEffect(() => {
    if (isCreating || !hasLoaded || useCommunitySettingsStore.getState().communityAddress === communityAddress) return;
    resetDraft();
    setDraft({
      title: title ?? '',
      description: description ?? '',
      address,
      suggested: suggested ?? {},
      rules: rules ?? [],
      roles: roles ?? {},
      settings: settings ?? {},
      challenges: challenges ?? [],
      communityAddress,
    });
  }, [isCreating, hasLoaded, communityAddress, title, description, address, suggested, rules, roles, settings, challenges, resetDraft, setDraft]);

  // the hooks catch save and create errors and report them only through onError and a later render, so the actions
  // read the outcome of the call they awaited from this ref
  const actionErrorRef = useRef<Error | undefined>(undefined);
  const draftGalleryLimit = useCommunitySettingsStore((state) => state.maxPostGalleryItems);
  const draftOptions = {
    ...publishOptions,
    // An edit that carries features replaces all of them, so a changed gallery limit goes in with the community's current ones.
    ...(draftGalleryLimit !== undefined && { features: withMaxPostGalleryItems(features, draftGalleryLimit) }),
  };
  const actionOptions = {
    ...draftOptions,
    onError: (actionError: Error) => {
      actionErrorRef.current = actionError;
    },
  };
  const { error: publishError, publishCommunityEdit } = usePublishCommunityEdit(actionOptions);
  const { error: createError, createdCommunity, createCommunity } = useCreateCommunity(actionOptions);
  const [hostCreatedAddress, setHostCreatedAddress] = useState<string>();
  const createdAddress = createdCommunity?.address ?? hostCreatedAddress;
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<Error | undefined>(publishError || createError);

  // Publishing reports failures through the hooks' error state, so each new one is shown; the actions clear or replace it.
  const [previousHookErrors, setPreviousHookErrors] = useState({ publishError, createError });
  if (previousHookErrors.publishError !== publishError || previousHookErrors.createError !== createError) {
    setPreviousHookErrors({ publishError, createError });
    if (publishError || createError) setError(publishError || createError);
  }

  /** Publishes the draft as an edit of the community; resolves the error it failed with, if any, or SignInRequiredError. */
  const save = async (): Promise<Error | undefined> => {
    if (!requireSignIn()) return new SignInRequiredError();
    setIsSaving(true);
    setError(undefined);
    actionErrorRef.current = undefined;
    const publish = hosted ? () => hostedCommunity.edit(toHostEdit(draftOptions)) : publishCommunityEdit;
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

  const createOnDefaultHost = async () => {
    const { communityAddress: _target, address: _address, ...createOptions } = draftOptions as Record<string, unknown>;
    const created = await defaultHost.createCommunity(createOptions);
    // The community exists once created, so a failed start must not hide it; it shows as unreachable until it runs.
    await created.start().catch((startError: unknown) => console.warn('Failed to start the new community:', startError));
    setHostCreatedAddress(created.address);
  };

  /**
   * Creates the draft as a new community on the default host or the connected node; the new community then opens. Resolves
   * the error it failed with, if any, or SignInRequiredError.
   */
  const create = async (): Promise<Error | undefined> => {
    if (!requireSignIn()) return new SignInRequiredError();
    setIsSaving(true);
    setError(undefined);
    actionErrorRef.current = undefined;
    const createHere = createsOnDefaultHost ? createOnDefaultHost : createCommunity;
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
    onCreated?.(newAddress);
    if (account) void subscribe();
    resetDraft();
    navigate(getCommunityPath(newAddress));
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
    features,
    hasLoaded,
    /** Why the community has not loaded; pkc-js keeps retrying, so a failed first load reports its last retry's error. */
    loadError: getCommunityLoadError(community),
    /** The community's first load failed for good. */
    hasFailedToLoad: community?.state === 'failed',
    isCreating,
    isAuthorProfile: !isCreating && suggested?.uiType === 'author',
    isConnectedToRpc,
    createStatus,
    hostError,
    /** The account's node runs this community, so its private settings are readable. */
    isHostedHere: Boolean(community?.settings),
    isOwnerOrAdmin,
    isReadOnly,
    isChallengesReadOnly,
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
