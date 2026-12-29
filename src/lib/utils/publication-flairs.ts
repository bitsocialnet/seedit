import type { Account, Community, PublishCommentOptions } from '@bitsocial/bitsocial-react-hooks';

export interface PublicationFlair {
  text: string;
  backgroundColor?: string;
  textColor?: string;
  expiresAt?: number;
}

// The account store merges distinct top-level fields on save. Keep choices outside the public author.
export const authorFlairKey = (publicKey: string) => 'seeditAuthorFlair:' + publicKey;

export const activeFlairs = (values: unknown): PublicationFlair[] => {
  if (!Array.isArray(values)) return [];
  const flairs = new Map<string, PublicationFlair>();
  for (const value of values) {
    if (typeof value?.text !== 'string' || !value.text.trim()) continue;
    const { text, backgroundColor, textColor, expiresAt } = value;
    if (expiresAt !== undefined && (!Number.isFinite(expiresAt) || expiresAt <= Date.now() / 1000)) continue;
    // Never copy other fields supplied by a community into a signed publication.
    const flair: PublicationFlair = { text };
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
  return activeFlairs(community.flairs?.author);
};

export const selectedAuthorFlair = (account: Account | undefined, publicKey: string, choices: PublicationFlair[]) => {
  const saved = account?.[authorFlairKey(publicKey)];
  if (!saved) return;
  return choices.find(
    ({ text, backgroundColor, textColor, expiresAt }) =>
      saved.text === text && saved.backgroundColor === backgroundColor && saved.textColor === textColor && saved.expiresAt === expiresAt,
  );
};

const matchesDestination = (address?: string, community?: Community) =>
  Boolean(address && community && (address === community.address || address === community.name || address === community.publicKey));

export type PostFlairDraft = { publicKey: string; selected: PublicationFlair[] };
export type PostFlairOptions = PostFlairDraft & { choices: PublicationFlair[]; required: boolean };

/** Rebuild the selection from the current community record. Never sign a withdrawn or renamed option. */
export const getPostFlairOptions = (address?: string, community?: Community, draft?: PostFlairDraft): PostFlairOptions | undefined => {
  const publicKey = community?.publicKey;
  if (!matchesDestination(address, community) || typeof publicKey !== 'string' || !publicKey) return;
  const required = community?.features?.requirePostFlairs === true;
  if (!required && community?.features?.postFlairs !== true) return;
  // An absent or empty list offers no choices. If a flair is mandatory, explain why the post cannot be sent.
  const choices = activeFlairs(community?.flairs?.post);
  if (!required && !choices.length) return;
  const saved = new Set(draft?.publicKey === publicKey ? draft.selected.map((value) => JSON.stringify(value)) : []);
  const selected = choices.filter((flair) => saved.has(JSON.stringify(flair)));
  return { publicKey, choices, selected, required };
};

export const withPublicationFlairs = (options: PublishCommentOptions, account?: Account, community?: Community, post?: PostFlairOptions) => {
  const address = options?.communityAddress;
  if (!account || !community || !matchesDestination(address, community)) return options;
  // The hooks can publish for a named account instead of the active account that supplied this choice.
  if (
    options.accountName ||
    options.author ||
    options.flairs ||
    options.signer ||
    options.pseudonymityMode ||
    options.validatePreparedComment ||
    options.publishAttemptId
  )
    return options;
  const publicKey = community.publicKey;
  if (!publicKey) return options;
  const flair = account[authorFlairKey(publicKey)] && selectedAuthorFlair(account, publicKey, offeredAuthorFlairs(community));
  const labels = !options.parentCid && post && post.publicKey === publicKey ? post.selected : [];
  if (!flair && !labels.length) return options;
  return {
    ...options,
    ...(flair && { author: { flairs: [flair] } }),
    ...(labels.length && { flairs: labels }),
    // A name can resolve to another community between choosing a flair and signing.
    validatePreparedComment: (_prepared: unknown, resolvedPublicKey?: string) =>
      resolvedPublicKey === publicKey && [flair, ...labels].every((item) => item?.expiresAt === undefined || item.expiresAt > Date.now() / 1000),
  };
};
