import { useState } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { isTestnetVotingChain } from '../../lib/pubsub-voter';
import type { DirectoryListCommunity } from '../../lib/utils/directory-list-utils';
import { useDirectoryVote, type DirectoryVoteOutcome } from '../../hooks/use-directory-vote';
import { useVoteTally, type VoteTallyState } from '../../hooks/use-vote-tally';
import type { DirectoryVoteNotice, DirectoryVotingProps, DirectoryVotingState } from './directory-voting-state';

// A listed community may lack a public key; such rows match the stored vote by name and resolve on click.
const getRowKey = ({ publicKey, address }: DirectoryListCommunity) => publicKey ?? address;

const getStatus = (tally: VoteTallyState, isAccountLoading: boolean): DirectoryVotingState['status'] => {
  if (tally.state === 'unavailable') return tally.reason === 'no-contest' ? 'no-contest' : isAccountLoading ? 'loading' : 'unavailable';
  return tally.state === 'joining' ? 'loading' : tally.state;
};

const getNotice = (outcome: DirectoryVoteOutcome, address: string): DirectoryVoteNotice | undefined => {
  switch (outcome.status) {
    case 'community-not-found':
    case 'community-unreachable':
      return { status: 'not-found', address };
    case 'ineligible':
    case 'unavailable':
    case 'failed':
      return outcome;
    default:
      return undefined;
  }
};

/** Joins the directory's vote and casts the account's ballot. Loaded on demand by DirectoryVoting. */
const LiveDirectoryVoting = ({ directoryCode, children }: DirectoryVotingProps) => {
  const account = useAccount();
  const voteTally = useVoteTally(directoryCode);
  const { votedCommunity, pendingVote, toggleVote, voteForAddress, submitCommunity } = useDirectoryVote(voteTally);
  // Kept with the account that cast the vote: the page stays open when the user signs in or switches accounts.
  const [lastResult, setLastResult] = useState<{ accountId?: string; notice?: DirectoryVoteNotice }>();
  const notice = lastResult?.accountId === account?.id ? lastResult?.notice : undefined;
  const status = getStatus(voteTally, !account?.pkc);

  const isVoted = (community: DirectoryListCommunity) =>
    Boolean(votedCommunity && (community.publicKey ? community.publicKey === votedCommunity.publicKey : community.address === votedCommunity.name));

  const cast = async (address: string, send: () => Promise<DirectoryVoteOutcome>) => {
    const accountId = account?.id;
    setLastResult(undefined);
    const outcome = await send();
    setLastResult({ accountId, notice: getNotice(outcome, address) });
    return outcome.status === 'voted' || outcome.status === 'withdrawn';
  };

  const vote = (community: DirectoryListCommunity) => {
    const { address, publicKey } = community;
    void cast(address, () => {
      if (votedCommunity && isVoted(community)) return toggleVote(votedCommunity);
      if (!publicKey) return voteForAddress(address, { source: 'row', key: getRowKey(community) });
      return toggleVote({ name: address.includes('.') ? address : undefined, publicKey });
    });
  };

  return children({
    status,
    error: voteTally.error,
    tally: voteTally.tally,
    isTestnet: voteTally.criteria && isTestnetVotingChain(voteTally.criteria.bucketChainId),
    notice: notice ?? (votedCommunity && !pendingVote ? { status: 'voted' } : undefined),
    // Not before the contest is joined: until then the standing vote cannot be shown, and a click on its row would cast it again.
    canVote: Boolean(voteTally.contest) && !pendingVote,
    isFormPending: pendingVote?.source === 'form',
    isVoted,
    isPending: (community) => pendingVote?.source === 'row' && pendingVote.key === getRowKey(community),
    vote,
    submit: (address) => cast(address.trim(), () => submitCommunity(address)),
  });
};

export default LiveDirectoryVoting;
