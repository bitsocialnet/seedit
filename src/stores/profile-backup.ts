import { createCrosspost, type Comment } from '@bitsocial/bitsocial-react-hooks';
import accountsStore from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js';
import { publishComment } from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-actions.js';
import communitiesStore from '@bitsocial/bitsocial-react-hooks/dist/stores/communities/communities-store.js';
import { getProfileSigner } from '../lib/utils/author-profile-utils';
import { getBackupAddress, useProfileStore } from './use-profile-store';
import useChallengesStore from './use-challenges-store';

const pending = new Set<string>();

/** Called only for a successful publication, never by observing history (which could expose older private activity). */
export const backupPublishedPost = async (post: Comment) => {
  const { activeAccountId, accounts, accountsComments } = accountsStore.getState();
  const account = activeAccountId && accounts[activeAccountId];
  if (!account || !post.cid || post.parentCid || post.pendingApproval || post.pseudonymityMode) return;
  const profile: string | undefined = account.signer?.address;
  const record = post.raw?.comment;
  // Never link a community's pseudonym to the author's key, or publish after switching accounts.
  if (!profile || record?.parentCid || record?.pseudonymityMode || getProfileSigner(record?.signature) !== profile) return;
  if ([record.communityPublicKey, post.communityPublicKey, post.communityAddress].includes(profile)) return;

  const preferences = useProfileStore.getState().profiles[profile];
  if (preferences?.backup === false) return;
  const community = communitiesStore.getState().communities[profile];
  if (!getBackupAddress(account, Boolean(preferences?.local), community)) return;

  const key = profile + '/' + post.cid;
  if (pending.has(key)) return;
  const alreadyCopied = (entry: Comment) => entry?.crosspost?.cid === post.cid;
  if (community?.posts?.pages?.new?.comments?.some(alreadyCopied)) return;
  if (accountsComments[account.id]?.some((entry) => (entry.communityAddress === profile || entry.communityPublicKey === profile) && alreadyCopied(entry))) return;

  // The hooks persist a pending account comment before returning, including a failed copy the user can retry.
  pending.add(key);
  try {
    await publishComment(
      {
        communityAddress: profile,
        crosspost: createCrosspost(post),
        onChallenge: (...args: unknown[]) => useChallengesStore.getState().addChallenge(args),
        onChallengeVerification: () => {},
        onError: () => {},
      },
      account.name,
    );
  } finally {
    pending.delete(key);
  }
};
