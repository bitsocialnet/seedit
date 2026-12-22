import { matchPath, useLocation } from 'react-router-dom';
import { useDirectoryVoteRefresh } from '../../hooks/use-directory-vote-refresh';
import { useDirectoryVoteVisits } from '../../hooks/use-directory-vote-visits';
import { DIRECTORY_INDEX_PATH } from '../../lib/utils/community-route-utils';

/** Keeps the account's directory votes counted while it still visits what it voted for. Renders nothing. */
const DirectoryVoteKeeper = () => {
  const { pathname } = useLocation();
  const community = matchPath('/s/:communityAddress/*', pathname)?.params.communityAddress;
  const directoryCode = matchPath(`${DIRECTORY_INDEX_PATH}/:directoryCode/*`, pathname)?.params.directoryCode;
  useDirectoryVoteRefresh();
  useDirectoryVoteVisits(community ?? directoryCode);
  return null;
};

export default DirectoryVoteKeeper;
