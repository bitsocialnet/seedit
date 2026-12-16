import type { SeeditDirectoryCode } from './directory-codes';

/**
 * A directory the account blocked. Blocking a directory blocks the community it recommends, and each one it recommends
 * later, through the account's blocked addresses, so feeds leave them out as they do any blocked community.
 */
export interface SeeditBlockedDirectory {
  /** The addresses this block added to the account's blocked addresses: unblocking the directory removes only these,
   * not a community the account had blocked on its own. */
  addedAddresses: string[];
}

export type SeeditBlockedDirectories = Partial<Record<SeeditDirectoryCode, SeeditBlockedDirectory>>;

interface DirectoryBlockAccount {
  blockedAddresses?: Record<string, boolean>;
  seeditBlockedDirectories?: SeeditBlockedDirectories;
}

// Directory codes are never Object.prototype keys (see directory-codes), so a plain lookup is safe.
export const isDirectoryBlocked = (account: DirectoryBlockAccount | undefined, directoryCode: SeeditDirectoryCode | undefined): boolean =>
  Boolean(directoryCode && account?.seeditBlockedDirectories?.[directoryCode]);

/**
 * The blocked directory that added this address to the blocked addresses, while the address is still blocked. While
 * that directory stays blocked, unblocking only the address would be undone, so the address is unblocked with it.
 */
export const getBlockingDirectoryCode = (account: DirectoryBlockAccount | undefined, address: string | undefined): SeeditDirectoryCode | undefined => {
  if (!address || !account?.blockedAddresses?.[address]) return undefined;
  const blockedDirectories = Object.entries(account?.seeditBlockedDirectories ?? {}) as [SeeditDirectoryCode, SeeditBlockedDirectory | undefined][];
  return blockedDirectories.find(([, blockedDirectory]) => blockedDirectory?.addedAddresses.includes(address))?.[0];
};

/**
 * Keeps a blocked directory's block current. It blocks the community the directory recommends now, unless the account
 * blocked it already. It forgets a former recommendation the account has unblocked on its own, so blocking that one
 * again is the account's own block, which unblocking the directory keeps. A directory that is not blocked is left as it is.
 */
export const reconcileBlockedDirectoryAccount = <T extends DirectoryBlockAccount>(
  account: T,
  directoryCode: SeeditDirectoryCode,
  winnerAddress: string | undefined,
): T => {
  const blockedDirectory = account.seeditBlockedDirectories?.[directoryCode];
  if (!blockedDirectory || !winnerAddress) return account;
  // The current recommendation stays listed when the account unblocked it on its own: the directory blocks it again.
  const addedAddresses = blockedDirectory.addedAddresses.filter((address) => address === winnerAddress || account.blockedAddresses?.[address]);
  const isWinnerBlocked = Boolean(account.blockedAddresses?.[winnerAddress]);
  // A winner another blocked directory blocked is listed by both, so unblocking either leaves it blocked by the other.
  const isListed = addedAddresses.includes(winnerAddress);
  const isShared = isWinnerBlocked && !isListed && Boolean(getBlockingDirectoryCode(account, winnerAddress));
  if (isWinnerBlocked && !isShared && addedAddresses.length === blockedDirectory.addedAddresses.length) return account;
  if ((!isWinnerBlocked || isShared) && !isListed) addedAddresses.push(winnerAddress);

  return {
    ...account,
    blockedAddresses: isWinnerBlocked ? account.blockedAddresses : { ...account.blockedAddresses, [winnerAddress]: true },
    seeditBlockedDirectories: {
      ...account.seeditBlockedDirectories,
      [directoryCode]: { addedAddresses },
    },
  };
};

/** Blocks the directory and the community it recommends now. */
export const blockDirectoryAccount = <T extends DirectoryBlockAccount>(account: T, directoryCode: SeeditDirectoryCode, winnerAddress: string | undefined): T => {
  const blocked = isDirectoryBlocked(account, directoryCode)
    ? account
    : { ...account, seeditBlockedDirectories: { ...account.seeditBlockedDirectories, [directoryCode]: { addedAddresses: [] } } };
  return reconcileBlockedDirectoryAccount(blocked, directoryCode, winnerAddress);
};

/** Unblocks the directory and the communities its block added, keeping any the account blocked on its own. */
export const unblockDirectoryAccount = <T extends DirectoryBlockAccount>(account: T, directoryCode: SeeditDirectoryCode): T => {
  if (!isDirectoryBlocked(account, directoryCode)) return account;

  const { [directoryCode]: blockedDirectory, ...seeditBlockedDirectories } = account.seeditBlockedDirectories ?? {};
  const blockedAddresses = { ...account.blockedAddresses };
  const stillBlockedByDirectory = new Set(Object.values(seeditBlockedDirectories).flatMap((directory) => directory?.addedAddresses ?? []));
  for (const address of blockedDirectory?.addedAddresses ?? []) if (!stillBlockedByDirectory.has(address)) delete blockedAddresses[address];
  return { ...account, blockedAddresses, seeditBlockedDirectories };
};
