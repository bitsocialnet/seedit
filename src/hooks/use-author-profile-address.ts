import { useMemo } from 'react';
import { useResolvedAuthorAddress } from '@bitsocial/bitsocial-react-hooks';
import { isAuthorKey } from '../lib/utils/author-profile-utils';

/** BSIP-14 profiles are loaded by author key, never as a community bearing the author's name. */
export const useAuthorProfileAddress = (address: string | undefined) => {
  const isName = Boolean(address?.includes('.'));
  const resolution = useResolvedAuthorAddress(isName ? { author: { address }, cache: false } : undefined);
  const resolvedAddress = resolution.resolvedAddress;
  const invalidKey = Boolean(resolvedAddress && !isAuthorKey(resolvedAddress));
  const invalidKeyError = useMemo(() => (invalidKey ? new Error('Author name did not resolve to an Ed25519 key address') : undefined), [invalidKey]);
  return {
    address: isName ? (invalidKey ? undefined : resolvedAddress) : address,
    error: isName ? invalidKeyError || resolution.error : undefined,
    state: isName ? resolution.state : 'succeeded',
  };
};

export type AuthorProfileResolution = ReturnType<typeof useAuthorProfileAddress>;
