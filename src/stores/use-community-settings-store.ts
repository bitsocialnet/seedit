import { PublishCommunityEditOptions } from '@bitsocial/bitsocial-react-hooks';
import { Roles } from '../lib/utils/user-utils';
import type { PostLinkRequirements } from '../lib/utils/post-link-utils';
import { create } from 'zustand';

export type CommunitySettingsState = {
  challenges: any[] | undefined;
  title: string | undefined;
  description: string | undefined;
  address: string | undefined;
  suggested: any | undefined;
  /** The community record that the form's current suggestions were edited against. */
  recordSuggested: Record<string, unknown> | undefined;
  /** One local revision per field the owner explicitly set or cleared. Never sent to the node. */
  editedAppearance: ReadonlyMap<string, symbol> | undefined;
  rules: string[] | undefined;
  roles: Roles | undefined;
  settings: any | undefined;
  /** The post gallery limit the draft sets; undefined until it is changed, so a save leaves the community's features alone. */
  maxPostGalleryItems: number | undefined;
  postLinkRequirements: PostLinkRequirements | undefined;
  communityAddress: string | undefined;
  /** The address the community has now: the one its record shows, or the one last saved from this draft until the record changes. */
  currentAddress: string | undefined;
  /** The address the community's record showed when `currentAddress` was last taken from it. */
  recordAddress: string | undefined;
  // Keep a creation draft only for the account that started it.
  createDraftOwner: string | undefined;
  // A directory application is never a PKC community field or a subscription.
  proposedDirectory: string;
  publishCommunityEditOptions: PublishCommunityEditOptions;
  setCommunitySettingsStore: (data: Partial<CommunitySettingsState>) => void;
  resetCommunitySettingsStore: () => void;
};

const useCommunitySettingsStore = create<CommunitySettingsState>((set) => ({
  challenges: undefined,
  title: undefined,
  description: undefined,
  address: undefined,
  suggested: undefined,
  recordSuggested: undefined,
  editedAppearance: undefined,
  rules: undefined,
  roles: undefined,
  settings: undefined,
  maxPostGalleryItems: undefined,
  postLinkRequirements: undefined,
  communityAddress: undefined,
  currentAddress: undefined,
  recordAddress: undefined,
  createDraftOwner: undefined,
  proposedDirectory: '',
  publishCommunityEditOptions: {},
  setCommunitySettingsStore: (props) =>
    set((state) => {
      const nextState = { ...state };
      Object.entries(props).forEach(([key, value]) => {
        if (value !== undefined) {
          (nextState as any)[key] = value;
        }
      });
      const editOptions: Partial<CommunitySettingsState> = {};
      if (nextState.title !== undefined) editOptions.title = nextState.title?.trim() === '' ? undefined : nextState.title;
      if (nextState.description !== undefined) editOptions.description = nextState.description?.trim() === '' ? undefined : nextState.description;
      if (nextState.address !== undefined) editOptions.address = nextState.address?.trim() === '' ? undefined : nextState.address;
      if (nextState.suggested !== undefined) editOptions.suggested = nextState.suggested;
      if (nextState.rules !== undefined) editOptions.rules = nextState.rules;
      if (nextState.roles !== undefined) editOptions.roles = nextState.roles;
      if (nextState.settings !== undefined) editOptions.settings = nextState.settings;
      if (nextState.communityAddress !== undefined) editOptions.communityAddress = nextState.communityAddress?.trim() === '' ? undefined : nextState.communityAddress;
      nextState.publishCommunityEditOptions = editOptions;
      return nextState;
    }),
  resetCommunitySettingsStore: () =>
    set(() => {
      return {
        challenges: undefined,
        title: undefined,
        description: undefined,
        address: undefined,
        suggested: undefined,
        recordSuggested: undefined,
        editedAppearance: undefined,
        rules: undefined,
        roles: undefined,
        settings: undefined,
        maxPostGalleryItems: undefined,
        postLinkRequirements: undefined,
        communityAddress: undefined,
        currentAddress: undefined,
        recordAddress: undefined,
        createDraftOwner: undefined,
        proposedDirectory: '',
        publishCommunityEditOptions: {},
      };
    }),
}));

export default useCommunitySettingsStore;
