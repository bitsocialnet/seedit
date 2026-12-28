import { create } from 'zustand';

/**
 * The ballot being resolved, signed, and broadcast: from a directory row (keyed by its public key,
 * or its address when the list has no key) or from the submit form.
 */
export type PendingDirectoryVote = { source: 'row'; key: string } | { source: 'form' };

/**
 * The votes being sent, by wallet and contest: the user can switch accounts and vote with that one meanwhile, or leave
 * the page, which does not stop a ballot being signed, and come back before it is sent.
 */
const usePendingDirectoryVotesStore = create<Record<string, PendingDirectoryVote | undefined>>(() => ({}));

export default usePendingDirectoryVotesStore;
