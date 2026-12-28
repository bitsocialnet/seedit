import { useEffect } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { getBrowserHeliaNode, getBrowserNameResolvers } from '../lib/browser-libp2p-account';

const runWhenIdle = (callback: () => void) => {
  // Safari has no requestIdleCallback.
  if (typeof requestIdleCallback === 'function') requestIdleCallback(callback, { timeout: 1500 });
  else setTimeout(callback, 500);
};

/**
 * Lets votes choose the community each /s/<code> opens, by following every directory's votes while Seedit is open. The
 * voting libraries are imported once the browser is idle. Until the votes have loaded, and for an account without a
 * peer-to-peer node, a directory opens the last voted community, or the published list's winner.
 */
export const useDirectoryVoteWinners = (): void => {
  const account = useAccount();
  const helia = getBrowserHeliaNode(account);
  const nameResolvers = getBrowserNameResolvers(account);

  useEffect(() => {
    if (!helia) return;

    let isStopped = false;
    let stopWatching: (() => void) | undefined;
    runWhenIdle(() => {
      if (isStopped) return;
      import('./use-vote-tally')
        .then(({ watchVotedWinners }) => {
          if (!isStopped) stopWatching = watchVotedWinners({ helia, nameResolvers });
        })
        .catch((error) => console.warn('Failed to follow directory votes', error));
    });
    return () => {
      isStopped = true;
      stopWatching?.();
    };
  }, [helia, nameResolvers]);
};
