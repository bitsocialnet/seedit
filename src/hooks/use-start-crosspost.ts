import { type Comment, createCrosspost } from '@bitsocial/bitsocial-react-hooks';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { getCommentCommunityAddress } from '../lib/utils/comment-utils';
import { stripCommentPostOptionMarkers } from '../lib/utils/fivechan-post-options';
import usePublishPostStore from '../stores/use-publish-post-store';

/**
 * Starts a crosspost of a published post: a fresh submit form titled after the source, with the crosspost attached.
 * Returns undefined for a comment that cannot be crossposted, such as one still publishing or one that failed.
 */
const useStartCrosspost = (comment: Comment | undefined) => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  if (!comment?.cid || !comment.raw?.comment || comment.state === 'failed') return undefined;

  return () => {
    const communityAddress = getCommentCommunityAddress(comment);
    const sourceTitle = comment.title?.trim() || stripCommentPostOptionMarkers(comment.content, comment, communityAddress)?.trim().slice(0, 300) || t('crosspost');
    const { resetPublishPostStore, setPublishPostStore } = usePublishPostStore.getState();
    resetPublishPostStore();
    setPublishPostStore({ title: sourceTitle, crosspost: createCrosspost(comment) });
    navigate('/submit');
  };
};

export default useStartCrosspost;
