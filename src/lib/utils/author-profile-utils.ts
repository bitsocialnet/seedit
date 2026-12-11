import type { Community } from '@bitsocial/bitsocial-react-hooks';

/** The record retained by pkc-js after verification, before account edits overlay the hook result. */
export const getPublishedProfileRecord = (community: Community | undefined) => community?.raw?.communityIpfs;
