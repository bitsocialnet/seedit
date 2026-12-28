import type { Account, Community, PublishCommentOptions } from '@bitsocial/bitsocial-react-hooks';

export interface AuthorFlair {
  text: string;
  backgroundColor?: string;
  textColor?: string;
  expiresAt?: number;
}

// The account store merges distinct top-level fields on save. Keep choices outside the public author.
export const authorFlairKey = (publicKey: string) => 'seeditAuthorFlair:' + publicKey;

export const activeAuthorFlairs = (values: unknown): AuthorFlair[] => {
  if (!Array.isArray(values)) return [];
  const flairs = new Map<string, AuthorFlair>();
  for (const value of values) {
    if (typeof value?.text !== 'string' || !value.text.trim()) continue;
    const { text, backgroundColor, textColor, expiresAt } = value;
    if (expiresAt !== undefined && (!Number.isFinite(expiresAt) || expiresAt <= Date.now() / 1000)) continue;
    // Never copy other fields supplied by a community into a signed publication.
    const flair: AuthorFlair = { text };
    if (typeof backgroundColor === 'string') flair.backgroundColor = backgroundColor;
    if (typeof textColor === 'string') flair.textColor = textColor;
    if (expiresAt !== undefined) flair.expiresAt = expiresAt;
    flairs.set(JSON.stringify(flair), flair);
  }
  return [...flairs.values()];
};

export const offeredAuthorFlairs = (community?: Community) => {
  // Don't carry a stable public choice across a community's rotating pseudonyms.
  if (community?.features?.authorFlairs !== true || community.features.pseudonymityMode || typeof community.publicKey !== 'string' || !community.publicKey) return [];
  return activeAuthorFlairs(community.flairs?.author);
};

export const selectedAuthorFlair = (account: Account | undefined, publicKey: string, choices: AuthorFlair[]) => {
  const saved = account?.[authorFlairKey(publicKey)];
  if (!saved) return;
  return choices.find(
    ({ text, backgroundColor, textColor, expiresAt }) =>
      saved.text === text && saved.backgroundColor === backgroundColor && saved.textColor === textColor && saved.expiresAt === expiresAt,
  );
};

export const withAuthorFlair = (options: PublishCommentOptions, account?: Account, community?: Community) => {
  const address = options?.communityAddress;
  if (!address || !account || !community || (address !== community.address && address !== community.name && address !== community.publicKey)) return options;
  if (options.author || options.signer || options.pseudonymityMode || options.validatePreparedComment || options.publishAttemptId) return options;
  const publicKey = community.publicKey;
  if (!publicKey || !account[authorFlairKey(publicKey)]) return options;
  const flair = selectedAuthorFlair(account, publicKey, offeredAuthorFlairs(community));
  if (!flair) return options;
  return {
    ...options,
    author: { flairs: [flair] },
    // A name can resolve to another community between choosing a flair and signing.
    validatePreparedComment: (_prepared: unknown, resolvedPublicKey?: string) =>
      resolvedPublicKey === publicKey && (flair.expiresAt === undefined || flair.expiresAt > Date.now() / 1000),
  };
};
