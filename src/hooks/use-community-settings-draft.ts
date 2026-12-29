import { useState } from 'react';
import type { AppearanceField } from '../lib/utils/community-appearance';
import type { Role } from '@bitsocial/bitsocial-react-hooks';
import {
  getChallengesOptions,
  getDefaultChallengeName,
  getExcludeAddresses,
  parseExcludeAddresses,
  removeChallengeAt,
  type ChallengeExclude,
  type ChallengeSetting,
  type OfferedChallenges,
} from '../lib/utils/challenge-settings-utils';
import { getDisplayAddress } from '../lib/utils/address-utils';
import { MAX_GALLERY_ITEMS } from '../lib/utils/media-utils';
import type { Roles } from '../lib/utils/user-utils';
import useCommunitySettingsStore from '../stores/use-community-settings-store';

// Each hook reads one field of the community settings draft, so editing one field leaves the others' editors alone.

/** Preserve commas and spaces while typing, but discard text that belongs to a removed exclusion group. */
export const useChallengeAddressDraft = (exclude: ChallengeExclude) => {
  const [typed, setTyped] = useState<string>();
  const stored = getExcludeAddresses(exclude);
  const matches = typed !== undefined && parseExcludeAddresses(typed).sort().join(',') === [...stored].sort().join(',');
  return { value: matches ? typed : stored.map(getDisplayAddress).join(', '), setTyped };
};

/** The node replaces suggested as a unit. Remember the owner's choices even when an incoming record temporarily matches them. */
export const useAppearanceDraft = () => {
  const suggested = useCommunitySettingsStore((state) => state.suggested);
  const update = (field: AppearanceField, value: string) => {
    const draft = useCommunitySettingsStore.getState();
    const next = { ...draft.suggested };
    if (value.trim()) next[field] = value.trim();
    else delete next[field];
    draft.setCommunitySettingsStore({ suggested: next, editedAppearance: new Map(draft.editedAppearance).set(field, Symbol()) });
  };
  return { suggested, update };
};

export const useProfileAvatarDraft = () => {
  const { suggested, update } = useAppearanceDraft();
  return {
    avatarUrl: typeof suggested?.avatarUrl === 'string' ? suggested.avatarUrl : '',
    setAvatarUrl: (value: string) => update('avatarUrl', value),
  };
};

/** The rules in the community settings draft, and edits to them. */
export const useCommunityRulesDraft = () => {
  const rules = useCommunitySettingsStore((state) => state.rules);
  const setDraft = useCommunitySettingsStore((state) => state.setCommunitySettingsStore);
  const current = rules ?? [];

  return {
    rules,
    addRule: () => setDraft({ rules: [...current, ''] }),
    setRule: (index: number, rule: string) => setDraft({ rules: current.map((currentRule, ruleIndex) => (ruleIndex === index ? rule : currentRule)) }),
    removeRule: (index: number) => setDraft({ rules: current.filter((_, ruleIndex) => ruleIndex !== index) }),
  };
};

/** The moderators in the community settings draft, keyed by author address, and edits to them. */
export const useCommunityModeratorsDraft = () => {
  const roles = useCommunitySettingsStore((state) => state.roles);
  const setDraft = useCommunitySettingsStore((state) => state.setCommunitySettingsStore);

  return {
    roles,
    // a new moderator starts with an empty address until one is typed
    addModerator: () => setDraft({ roles: { ...roles, '': { role: 'moderator' } } }),
    /** Renames the moderator at a position, keeping the order the list shows. */
    setModeratorAddress: (index: number, address: string) => {
      const entries = Object.entries(roles ?? {});
      if (!entries[index]) return;
      entries[index] = [address, entries[index][1]];
      setDraft({ roles: Object.fromEntries(entries) as Roles });
    },
    setModeratorRole: (address: string, role: Role['role']) => setDraft({ roles: { ...roles, [address]: { role } } }),
    removeModerator: (address: string) => setDraft({ roles: Object.fromEntries(Object.entries(roles ?? {}).filter(([current]) => current !== address)) as Roles }),
  };
};

/**
 * The challenges in the community settings draft and edits to them. Without readable settings, the community's
 * published challenges are shown instead. `offeredChallenges` are those of the node the community is created or
 * edited on, which new and switched challenges start from.
 */
export const useCommunityChallengesDraft = (publishedChallenges: ChallengeSetting[] | undefined, offeredChallenges: OfferedChallenges) => {
  const settings = useCommunitySettingsStore((state) => state.settings);
  const setDraft = useCommunitySettingsStore((state) => state.setCommunitySettingsStore);
  const challengeOptions = getChallengesOptions(offeredChallenges);
  const newChallengeName = getDefaultChallengeName(offeredChallenges);
  const challenges: ChallengeSetting[] = settings?.challenges || publishedChallenges || [];

  const updateChallenges = (update: (challenges: ChallengeSetting[]) => ChallengeSetting[]) =>
    setDraft({ settings: { ...settings, challenges: update(settings?.challenges ?? []) } });
  const updateChallenge = (index: number, update: (challenge: ChallengeSetting) => ChallengeSetting) =>
    updateChallenges((current) => current.map((challenge, challengeIndex) => (challengeIndex === index ? update(challenge) : challenge)));
  const updateExcludeGroups = (index: number, update: (exclude: ChallengeExclude[]) => ChallengeExclude[]) =>
    updateChallenge(index, (challenge) => ({ ...challenge, exclude: update(challenge.exclude ?? []) }));

  return {
    challenges,
    addChallenge: () => updateChallenges((current) => [...current, { name: newChallengeName, options: challengeOptions[newChallengeName] || {} }]),
    removeChallenge: (index: number) => updateChallenges((current) => removeChallengeAt(current, index)),
    /** Switches a challenge to another one, starting from that challenge's default options. */
    setChallengeName: (index: number, name: string) => updateChallenge(index, (challenge) => ({ ...challenge, name, options: challengeOptions[name] || {} })),
    setChallengeOption: (index: number, option: string, value: string) =>
      updateChallenge(index, (challenge) => ({ ...challenge, options: { ...challenge.options, [option]: value } })),
    setPendingApproval: (index: number, pendingApproval: boolean) => updateChallenge(index, (challenge) => ({ ...challenge, pendingApproval })),
    addExcludeGroup: (index: number) => updateExcludeGroups(index, (groups) => [...groups, {}]),
    removeExcludeGroup: (index: number, groupIndex: number) => updateExcludeGroups(index, (groups) => groups.filter((_, currentIndex) => currentIndex !== groupIndex)),
    /** Applies an edit from challenge-settings-utils to one exclude group. */
    updateExcludeGroup: (index: number, groupIndex: number, update: (exclude: ChallengeExclude) => ChallengeExclude) =>
      updateExcludeGroups(index, (groups) => groups.map((group, currentIndex) => (currentIndex === groupIndex ? update(group) : group))),
  };
};

/**
 * How many gallery items a post may add after its link: the draft's limit once it is changed, else the one in
 * `communityFeatures`, the community's current features; 0 means galleries are off. A changed limit is kept to the items
 * Seedit shows.
 */
export const useCommunityGalleryLimitDraft = (communityFeatures: Record<string, unknown> | undefined) => {
  const draftLimit = useCommunitySettingsStore((state) => state.maxPostGalleryItems);
  const setDraft = useCommunitySettingsStore((state) => state.setCommunitySettingsStore);
  const savedLimit = typeof communityFeatures?.maxPostGalleryItems === 'number' ? communityFeatures.maxPostGalleryItems : 0;

  return {
    maxPostGalleryItems: draftLimit ?? savedLimit,
    maxAllowed: MAX_GALLERY_ITEMS,
    /** Takes the input's `valueAsNumber`; an empty (NaN) or zero limit turns galleries off. */
    setMaxPostGalleryItems: (value: number) => {
      setDraft({ maxPostGalleryItems: Number.isFinite(value) ? Math.min(Math.max(Math.trunc(value), 0), MAX_GALLERY_ITEMS) : 0 });
    },
  };
};
