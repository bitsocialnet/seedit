import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { type Comment, useCommunity } from '@bitsocial/bitsocial-react-hooks';
import { startPostingAnalytics } from '../lib/posting-analytics';
import { getShortDisplayAddress } from '../lib/utils/address-utils';
import { getMaxPostGalleryItems } from '../lib/utils/media-utils';
import { getPostLinkError, getPostLinkRequirements } from '../lib/utils/post-link-utils';
import { getPostFlairOptions } from '../lib/utils/publication-flairs';
import { isValidURL } from '../lib/utils/url-utils';
import usePublishPostStore from '../stores/use-publish-post-store';
import { getCommunityIdentifier } from './use-community-identifier';
import useIsCommunityOffline from './use-is-community-offline';
import usePublishCommentWithChallengeAbandon from './use-publish-comment-with-challenge-abandon';
import useResolvedCommunityRoute from './use-resolved-community-route';
import { useRequireSignIn } from './use-sign-in';

/**
 * Publishes the post draft in the shared submit store; both interfaces' submit pages use it.
 * The draft starts in the routed community, and a published post opens on its pending page.
 */
const useSubmitPost = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    crosspost,
    content,
    gallery,
    link,
    nsfw,
    spoiler,
    title,
    communityAddress,
    postFlairDraft,
    mediaUpload,
    publishCommentOptions,
    setPublishPostStore,
    resetPublishPostStore,
  } = usePublishPostStore();
  const { communityAddress: routeCommunityAddress } = useResolvedCommunityRoute();
  const requireSignIn = useRequireSignIn();

  useEffect(() => {
    // The generic submit route resumes the draft, including a destination chosen in the other layout.
    if (routeCommunityAddress) setPublishPostStore({ communityAddress: routeCommunityAddress } as Comment);
  }, [routeCommunityAddress, setPublishPostStore]);

  const community = useCommunity(communityAddress ? { community: getCommunityIdentifier(communityAddress) } : undefined);
  const shortAddress = communityAddress ? getShortDisplayAddress(communityAddress) : undefined;
  const { isOffline, offlineTitle } = useIsCommunityOffline(community);
  const maxGalleryItems = getMaxPostGalleryItems(community?.features);
  const requirements = getPostLinkRequirements(community?.features);
  const linkError = getPostLinkError(link, requirements);
  const linkRequirementError = linkError ? t(linkError) : undefined;
  // The limit is known only once the community's record loads; until then the community decides on publish.
  const galleryError =
    gallery && community?.updatedAt && gallery.length > maxGalleryItems
      ? maxGalleryItems > 0
        ? t('gallery_limit_alert', { max: maxGalleryItems })
        : t('gallery_not_allowed_alert')
      : undefined;

  // the store is cleared when the pending post is created, so the published draft is kept aside to
  // put back in the form when the user abandons the challenge instead of publishing
  const publishedDraftRef = useRef<{ draft: Comment; options: typeof publishCommentOptions } | undefined>(undefined);
  const restorePublishedDraft = () => {
    const publishedDraft = publishedDraftRef.current?.draft;
    publishedDraftRef.current = undefined;
    // The modal closes before cancellation finishes. Only restore into the empty store
    // left by resetPublishPostStore, never over a later draft, flair choice or media upload.
    const current = usePublishPostStore.getState();
    if (publishedDraft && !current.mediaUpload && !Object.keys(current.publishCommentOptions).length) setPublishPostStore(publishedDraft);
  };

  const postFlairs = getPostFlairOptions(communityAddress, community, postFlairDraft);
  const needsPostFlair = postFlairs?.required && !postFlairs.selected.length;
  const { index, publishComment } = usePublishCommentWithChallengeAbandon(publishCommentOptions, restorePublishedDraft, undefined, community, postFlairs);

  const [showErrors, setShowErrors] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const isSubmitting = isSaving || typeof index === 'number';
  const invalidField = !title?.trim() ? 'title' : link && !isValidURL(link) ? 'link' : !communityAddress?.trim() ? 'community' : undefined;
  const submitPost = () => {
    if (isSubmitting || !requireSignIn()) return;
    const attempt = startPostingAnalytics({ kind: 'post' });
    if (invalidField || linkRequirementError || galleryError || needsPostFlair) {
      attempt.finish('post_validation_failed');
      setShowErrors(true);
      return invalidField;
    }

    setShowErrors(false);
    publishedDraftRef.current = {
      draft: { communityAddress, title, content, link, spoiler, nsfw, crosspost, gallery, postFlairDraft } as Comment,
      options: publishCommentOptions,
    };
    // Saving can take several seconds. Editing the form during that time must not start another save.
    setIsSaving(true);
    void publishComment(attempt).finally(() => setIsSaving(false));
  };

  // Show the pending post even if the form has since changed. Keep those edits and wait for any
  // upload the author started in the meantime, since leaving the form would cancel that upload.
  useEffect(() => {
    if (typeof index !== 'number' || mediaUpload || !publishedDraftRef.current) return;
    if (usePublishPostStore.getState().publishCommentOptions === publishedDraftRef.current.options) resetPublishPostStore();
    navigate(`/profile/${index}`);
  }, [index, mediaUpload, resetPublishPostStore, navigate]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return {
    communityAddress,
    community,
    shortAddress,
    isOffline,
    offlineTitle,
    maxGalleryItems,
    galleryError,
    postFlairs,
    needsPostFlair,
    isSubmitting,
    linkRequired: requirements.requirePostLink,
    linkRequirementError,
    invalidField: showErrors ? invalidField : undefined,
    submitPost,
  };
};

export default useSubmitPost;
