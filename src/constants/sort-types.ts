export const sortTypes = ['hot', 'new', 'active', 'top'];

const legacyTopSortType = 'topAll';

export const normalizeRouteSortType = (sortType?: string): string | undefined => (sortType === legacyTopSortType ? 'top' : sortType);

export const isValidRouteSortType = (sortType?: string): boolean => {
  const normalizedSortType = normalizeRouteSortType(sortType);
  return !normalizedSortType || sortTypes.includes(normalizedSortType);
};

export const getRouteSortType = (sortType?: string): string => {
  const normalizedSortType = normalizeRouteSortType(sortType);
  return normalizedSortType && sortTypes.includes(normalizedSortType) ? normalizedSortType : sortTypes[0];
};

export const getFeedSortType = (sortType: string): string => (sortType === 'top' ? legacyTopSortType : sortType);

export const isLegacyTopRoute = (sortType?: string): boolean => sortType === legacyTopSortType;

export const getCanonicalTopPath = (pathname: string, search = ''): string => {
  // Router decodes the sort parameter. Match the same segment without rewriting the community's address.
  const segments = pathname.split('/');
  const index = segments.findLastIndex((segment) => {
    try {
      return decodeURIComponent(segment) === legacyTopSortType;
    } catch {
      return false;
    }
  });
  if (index !== -1) segments[index] = 'top';
  return segments.join('/') + search;
};
