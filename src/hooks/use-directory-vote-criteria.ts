import { useCallback, useSyncExternalStore } from 'react';
import type { Criteria } from '@bitsocial/pubsub-voting';
import { getCachedDirectoryVoteCriteria, subscribeDirectoryVoteCriteria } from '../lib/directory-vote-criteria';

export const useDirectoryVoteCriteria = (directoryCode: string): Criteria | undefined => {
  const getSnapshot = useCallback(() => getCachedDirectoryVoteCriteria().criteriaByDirectoryCode.get(directoryCode), [directoryCode]);
  return useSyncExternalStore(subscribeDirectoryVoteCriteria, getSnapshot, getSnapshot);
};
