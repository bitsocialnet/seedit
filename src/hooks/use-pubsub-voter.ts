import { useMemo } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { PubsubVoter } from '@bitsocial/pubsub-voting';
import { getBrowserHeliaNode, getBrowserNameResolvers } from '../lib/browser-libp2p-account';
import { getOrCreateBrowserPubsubVoter } from '../lib/pubsub-voter';

type PubsubVoterState =
  | { state: 'unavailable'; voter?: undefined; error?: undefined }
  | { state: 'ready'; voter: PubsubVoter; error?: undefined }
  | { state: 'failed'; voter?: undefined; error: Error };

export const usePubsubVoter = (): PubsubVoterState => {
  const account = useAccount();
  const helia = getBrowserHeliaNode(account);
  const nameResolvers = getBrowserNameResolvers(account);
  // getOrCreateBrowserPubsubVoter caches one voter per node and resolver set, so repeated renders reuse it.
  return useMemo<PubsubVoterState>(() => {
    if (!helia) return { state: 'unavailable' };

    try {
      return { state: 'ready', voter: getOrCreateBrowserPubsubVoter({ helia, nameResolvers }) };
    } catch (error) {
      const constructionError = error instanceof Error ? error : new Error(String(error));
      console.error('Failed to construct pubsub voter', constructionError);
      return { state: 'failed', error: constructionError };
    }
  }, [helia, nameResolvers]);
};
