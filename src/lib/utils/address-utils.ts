export const BSO_NAMES_URL = 'https://chain.bitsocial.net/names/';

/**
 * Returns a short display-safe version of an address.
 * If the address contains a dot (e.g. "my-community.bso"), it is returned as-is.
 * Otherwise the middle bytes (characters 8-20) are returned as the shortened form.
 */
const getShortAddress = (address?: string | null): string => {
  if (!address) return '';
  if (address.includes('.')) return address;
  if (address.length < 20) return '';
  return address.slice(8, 20);
};

export const getDisplayAddress = (address?: string | null): string => address ?? '';

export const getShortDisplayAddress = (address?: string | null): string => getDisplayAddress(getShortAddress(address));

export const getCompactCommunityDisplayName = (address?: string | null): string => getShortDisplayAddress(address).replace(/\.bso$/i, '');

export default getShortAddress;
