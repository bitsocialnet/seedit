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
 * Keeps a blocked directory's block current. It forgets an address the block added that the account has since unblocked
 * on its own, so blocking that one again is the account's own block, which unblocking the directory keeps; this needs no
 * winner. Given the community the directory recommends now, it blocks it too, unless the account blocked it already. A
 * directory that is not blocked is left as it is.
 */
export const reconcileBlockedDirectoryAccount = <T extends DirectoryBlockAccount>(
  account: T,
  directoryCode: SeeditDirectoryCode,
  winnerAddress: string | undefined,
): T => {
  const blockedDirectory = account.seeditBlockedDirectories?.[directoryCode];
  if (!blockedDirectory) return account;
  // The current recommendation stays listed when the account unblocked it on its own: the directory blocks it again.
  const addedAddresses = blockedDirectory.addedAddresses.filter((address) => address === winnerAddress || account.blockedAddresses?.[address]);
  const blockedAddresses = { ...account.blockedAddresses };
  if (winnerAddress) {
    const isWinnerBlocked = Boolean(blockedAddresses[winnerAddress]);
    const isListed = addedAddresses.includes(winnerAddress);
    // A winner another blocked directory blocked is listed by both, so unblocking either leaves it blocked by the other.
    const isShared = isWinnerBlocked && !isListed && Boolean(getBlockingDirectoryCode(account, winnerAddress));
    if ((!isWinnerBlocked || isShared) && !isListed) addedAddresses.push(winnerAddress);
    blockedAddresses[winnerAddress] = true;
  }
  const isUnchanged =
    addedAddresses.length === blockedDirectory.addedAddresses.length &&
    addedAddresses.every((address, index) => address === blockedDirectory.addedAddresses[index]) &&
    (!winnerAddress || Boolean(account.blockedAddresses?.[winnerAddress]));
  if (isUnchanged) return account;

  return {
    ...account,
    blockedAddresses,
    seeditBlockedDirectories: {
      ...account.seeditBlockedDirectories,
      [directoryCode]: { addedAddresses },
    },
  };
};

/**
 * The addresses a directory's block added that the account has since unblocked, other than its current recommendation,
 * which the directory blocks again.
 */
export const getUnblockedDirectoryAddresses = (
  account: DirectoryBlockAccount | undefined,
  directoryCode: SeeditDirectoryCode,
  winnerAddress: string | undefined,
): string[] =>
  (account?.seeditBlockedDirectories?.[directoryCode]?.addedAddresses ?? []).filter((address) => address !== winnerAddress && !account?.blockedAddresses?.[address]);

/**
 * Removes these addresses from what a directory's block added, whether or not they are blocked now: an address seen
 * unblocked and blocked again before this is saved is the account's own block.
 */
export const forgetDirectoryAddresses = <T extends DirectoryBlockAccount>(account: T, directoryCode: SeeditDirectoryCode, addresses: string[]): T => {
  const blockedDirectory = account.seeditBlockedDirectories?.[directoryCode];
  if (!blockedDirectory || !addresses.some((address) => blockedDirectory.addedAddresses.includes(address))) return account;
  return {
    ...account,
    seeditBlockedDirectories: {
      ...account.seeditBlockedDirectories,
      [directoryCode]: { addedAddresses: blockedDirectory.addedAddresses.filter((address) => !addresses.includes(address)) },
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
