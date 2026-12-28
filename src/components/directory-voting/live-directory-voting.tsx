import { useState } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { isTestnetVotingChain } from '../../lib/pubsub-voter';
import type { DirectoryListCommunity } from '../../lib/utils/directory-list-utils';
import { useDirectoryVote, type DirectoryVoteOutcome } from '../../hooks/use-directory-vote';
import { useVoteTally, type VoteTallyState } from '../../hooks/use-vote-tally';
import type { DirectoryVoteNotice, DirectoryVotingProps, DirectoryVotingState } from './directory-voting-state';

// A listed community may lack a public key; such rows match the stored vote by address (a name or the key itself) and resolve on click.
const getRowKey = ({ publicKey, address }: DirectoryListCommunity) => publicKey ?? address;

const getStatus = (tally: VoteTallyState, isAccountLoading: boolean): DirectoryVotingState['status'] => {
  if (tally.state === 'unavailable') return tally.reason === 'no-contest' ? 'no-contest' : isAccountLoading ? 'loading' : 'unavailable';
  return tally.state === 'joining' ? 'loading' : tally.state;
};

const getNotice = (outcome: DirectoryVoteOutcome, address: string): DirectoryVoteNotice | undefined => {
  switch (outcome.status) {
    case 'community-not-found':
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
  // By the account that cast the vote: the page stays open when the user switches accounts, and that one can vote meanwhile.
  const [notices, setNotices] = useState<Record<string, DirectoryVoteNotice | undefined>>({});
  const accountId = account?.id ?? '';
  const notice = notices[accountId];
  const status = getStatus(voteTally, !account?.pkc);

  const isVoted = (community: DirectoryListCommunity) =>
    Boolean(
      votedCommunity &&
      (community.publicKey ? community.publicKey === votedCommunity.publicKey : [votedCommunity.name, votedCommunity.publicKey].includes(community.address)),
    );

  const cast = async (address: string, send: () => Promise<DirectoryVoteOutcome>) => {
    const setNotice = (result: DirectoryVoteNotice | undefined) => setNotices((current) => ({ ...current, [accountId]: result }));
    setNotice(undefined);
    const outcome = await send();
    setNotice(getNotice(outcome, address));
    return outcome.status === 'voted' || outcome.status === 'withdrawn';
  };

  const vote = (community: DirectoryListCommunity) => {
    const { address, publicKey } = community;
    void cast(address, () => {
      if (votedCommunity && isVoted(community)) return toggleVote(votedCommunity, getRowKey(community));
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
