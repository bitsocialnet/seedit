import type { Community, CommunityLoadStatus } from '@bitsocial/bitsocial-react-hooks';

const getAvailablePostSortTypes = (community: Community): string[] => [
  ...new Set([...Object.keys(community.posts?.pages || {}), ...Object.keys(community.posts?.pageCids || {})]),
];

const hasCommunityRecord = (community: Community): boolean => community.updatedAt !== undefined || getAvailablePostSortTypes(community).length > 0;

// pkc-js creates a community `stopped` and the store keeps that entry until its first update starts, so a community
// without a record has only finished its first fetch once it failed, succeeded or waits to retry
const firstFetchEndedStates = new Set(['failed', 'succeeded', 'waiting-retry']);

/**
 * Whether any of a feed's communities is still loading its first record. A loaded community does not hide a peer that
 * is still loading. A community that failed or waits to retry does not count, nor one whose
 * `useCommunities().communityLoadStatuses` entry reports a failed first load, which also covers a community that failed
 * before it reached the store and so has no entry.
 */
export const hasLoadingFeedCommunities = (communities: Array<Community | undefined>, loadStatuses: CommunityLoadStatus[] = []): boolean =>
  communities.some(
    (community, index) =>
      !loadStatuses[index]?.firstLoadFailed && (!community || (!hasCommunityRecord(community) && !firstFetchEndedStates.has(community.updatingState || ''))),
  );
