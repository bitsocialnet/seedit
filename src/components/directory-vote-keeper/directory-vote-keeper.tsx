import { useMatch } from 'react-router-dom';
import { useDirectoryVoteRefresh } from '../../hooks/use-directory-vote-refresh';
import { useDirectoryVoteVisits } from '../../hooks/use-directory-vote-visits';
import { useDirectoryVoteWinners } from '../../hooks/use-directory-vote-winners';
import { DIRECTORY_INDEX_PATH } from '../../lib/utils/community-route-utils';

/** Lets votes choose what each directory opens, and keeps the account's own votes counted while it still visits what it voted for. Renders nothing. */
const DirectoryVoteKeeper = () => {
  const community = useMatch('/s/:communityAddress/*')?.params.communityAddress;
  const directoryCode = useMatch(`${DIRECTORY_INDEX_PATH}/:directoryCode/*`)?.params.directoryCode;
  useDirectoryVoteRefresh();
  useDirectoryVoteWinners();
  useDirectoryVoteVisits(community ?? directoryCode);
  return null;
};

export default DirectoryVoteKeeper;
