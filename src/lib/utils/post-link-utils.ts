import { getGalleryItemFromUrl } from './media-utils';

export type PostLinkRequirements = {
  requirePostLink?: boolean;
  requirePostLinkIsMedia?: boolean;
};

/** Requiring a media URL also makes the link field mandatory. */
export const getPostLinkRequirements = (features: Record<string, unknown> | undefined, draft?: PostLinkRequirements) => {
  const requirePostLinkIsMedia = draft?.requirePostLinkIsMedia ?? features?.requirePostLinkIsMedia === true;
  const requirePostLink = requirePostLinkIsMedia || (draft?.requirePostLink ?? features?.requirePostLink === true);
  return { requirePostLink, requirePostLinkIsMedia };
};

export const getPostLinkError = (link: string | undefined, requirements: PostLinkRequirements) => {
  if (requirements.requirePostLinkIsMedia) return link && getGalleryItemFromUrl(link) ? undefined : 'post_requires_media';
  if (!requirements.requirePostLink) return;
  try {
    if (link && new URL(link).protocol === 'https:') return;
  } catch {
    // A partial URL is still being typed.
  }
  return 'post_requires_link';
};
