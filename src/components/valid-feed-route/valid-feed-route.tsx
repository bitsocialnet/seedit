import type { ReactNode } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { getRouteSortType, isValidRouteSortType } from '../../constants/sort-types';
import { isValidTimeFilterName, isValidTopTimeFilterName } from '../../hooks/use-time-filter';
import { getTopTimeFilterFromSearch } from '../../lib/utils/time-filter-utils';
import NotFound from '../not-found';

interface ValidFeedRouteProps {
  children: ReactNode;
}

/** Keep an invalid filter in the URL so it stays copyable, including in old bookmarked paths. */
const ValidFeedRoute = ({ children }: ValidFeedRouteProps) => {
  const { sortType, timeFilterName } = useParams();
  const { search } = useLocation();
  const isValidTimeFilter =
    getRouteSortType(sortType) === 'top' ? isValidTopTimeFilterName(timeFilterName || getTopTimeFilterFromSearch(search)) : isValidTimeFilterName(timeFilterName);

  return isValidRouteSortType(sortType) && isValidTimeFilter ? children : <NotFound />;
};

export default ValidFeedRoute;
