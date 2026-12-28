import { lazy, Suspense } from 'react';
import type { DirectoryVotingProps, DirectoryVotingState } from './directory-voting-state';

const idle = (status: DirectoryVotingState['status']): DirectoryVotingState => ({
  status,
  canVote: false,
  isFormPending: false,
  isVoted: () => false,
  isPending: () => false,
  vote: () => {},
  submit: async () => false,
});

const LOADING = idle('loading');
const UNAVAILABLE = idle('unavailable');

// The voting library and viem load after the app's first render, or with the first directory page if that comes first. A
// failed download leaves the page readable without votes.
const LiveDirectoryVoting = lazy(() =>
  import('./live-directory-voting').catch((error: unknown) => {
    console.warn('Failed to load directory voting', error);
    return { default: ({ children }: DirectoryVotingProps) => children(UNAVAILABLE) };
  }),
);

const DirectoryVoting = ({ directoryCode, children }: DirectoryVotingProps) => (
  <Suspense fallback={children(LOADING)}>
    <LiveDirectoryVoting key={directoryCode} directoryCode={directoryCode}>
      {children}
    </LiveDirectoryVoting>
  </Suspense>
);

export default DirectoryVoting;
