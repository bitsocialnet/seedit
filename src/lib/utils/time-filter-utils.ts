export const getTopTimeFilterFromSearch = (search: string) => {
  const value = new URLSearchParams(search).get('t');
  return value === '7d' ? '1w' : value;
};

// For an old URL, Router has already matched and validated the final segment. Remove the raw segment
// even if it is percent-encoded or ends in a slash.
export const getPathWithoutTimeFilter = (pathname: string, timeFilterName: string | undefined, search = ''): string => {
  const path = timeFilterName ? pathname.replace(/\/[^/]+\/*$/, '') : pathname;
  return path + search;
};

export const getTopTimeFilterPath = (pathname: string, currentTimeFilterName: string | undefined, nextTimeFilterName: string, search = ''): string => {
  const query = new URLSearchParams(search);
  query.set('t', nextTimeFilterName);
  return getPathWithoutTimeFilter(pathname, currentTimeFilterName) + '?' + query.toString();
};
