import type { ReactNode } from 'react';
import type { ContestTally } from '@bitsocial/pubsub-voting';
import type { DirectoryListCommunity } from '../../lib/utils/directory-list-utils';

export type DirectoryVoteNotice =
  | { status: 'voted' }
  | { status: 'unavailable' }
  | { status: 'not-found'; address: string }
  | { status: 'ineligible'; address: string; testnet: boolean }
  | { status: 'failed'; error: Error };

/** What a directory page needs to show and cast votes. */
export interface DirectoryVotingState {
  /** 'no-contest': this directory has no vote. 'unavailable': this session has no peer-to-peer node to vote with. */
  status: 'loading' | 'ready' | 'unavailable' | 'no-contest' | 'failed';
  error?: Error;
  tally?: ContestTally;
  /** Whether the contest runs on a testnet; undefined until the contest is known. */
  isTestnet?: boolean;
  /** The result of the last vote attempt, or that this account's vote stands. */
  notice?: DirectoryVoteNotice;
  canVote: boolean;
  isFormPending: boolean;
  isVoted: (community: DirectoryListCommunity) => boolean;
  isPending: (community: DirectoryListCommunity) => boolean;
  /** Votes for a community of the directory page, or withdraws the vote it already has. */
  vote: (community: DirectoryListCommunity) => void;
  /** Votes for a typed address; true once the vote is sent. */
  submit: (address: string) => Promise<boolean>;
}

export interface DirectoryVotingProps {
  directoryCode: string;
  children: (voting: DirectoryVotingState) => ReactNode;
}
