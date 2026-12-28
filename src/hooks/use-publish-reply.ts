import { useCallback, useMemo, useRef } from 'react';
import { type Comment, useAccount } from '@bitsocial/bitsocial-react-hooks';
import type { PostingAnalyticsAttempt } from '../lib/posting-analytics';
import usePublishReplyStore from '../stores/use-publish-reply-store';
import usePublishCommentWithChallengeAbandon from './use-publish-comment-with-challenge-abandon';
import { useRequireSignIn } from './use-sign-in';

// An inbox row can unmount while its save is in flight. The draft's identity survives the remount.
const savingReplies = new WeakMap<object, Set<string | undefined>>();

const replyFields = (parentCid: string, communityAddress: string, postCid?: string) => {
  const update = (changes: Comment) => {
    const { publishReplyOptions, setReplyStore } = usePublishReplyStore.getState();
    setReplyStore({ spoiler: false, nsfw: false, ...publishReplyOptions[parentCid], communityAddress, parentCid, postCid: postCid ?? parentCid, ...changes });
  };
  return {
    content: (content: string) => update({ content: content || undefined }),
    link: (link: string) => update({ link: link || undefined }),
    spoiler: (spoiler: boolean) => update({ spoiler }),
    nsfw: (nsfw: boolean) => update({ nsfw }),
  };
};

const usePublishReply = ({ cid, communityAddress, postCid }: { cid: string; communityAddress: string; postCid: string | undefined }) => {
  const accountId = useAccount()?.id;
  const publishReplyOptions = usePublishReplyStore((state) => state.publishReplyOptions[cid]);
  const setPublishReplyOptions = useMemo(() => replyFields(cid, communityAddress, postCid), [cid, communityAddress, postCid]);
  const publishedDraftRef = useRef<Comment | undefined>(undefined);

  const restorePublishedDraft = () => {
    const publishedDraft = publishedDraftRef.current;
    publishedDraftRef.current = undefined;
    const { publishReplyOptions, setReplyStore } = usePublishReplyStore.getState();
    const draft = publishReplyOptions[cid];
    if (publishedDraft && !draft?.content && !draft?.link && !draft?.spoiler && !draft?.nsfw) setReplyStore(publishedDraft);
  };

  const resetPublishReplyOptions = useCallback(() => {
    // Removing an earlier pending reply can shift this one's index and trigger a second reset.
    const { publishReplyOptions, resetReplyStore } = usePublishReplyStore.getState();
    if (publishReplyOptions[cid] === publishedDraftRef.current) resetReplyStore(cid);
  }, [cid]);

  const { index, publishComment } = usePublishCommentWithChallengeAbandon(publishReplyOptions, restorePublishedDraft);
  const requireSignIn = useRequireSignIn();
  const publishReply = async (attempt?: PostingAnalyticsAttempt) => {
    // the draft stays in the form while the user signs up
    if (!requireSignIn() || !publishReplyOptions || usePublishReplyStore.getState().publishReplyOptions[cid] !== publishReplyOptions) return;
    const saving = savingReplies.get(publishReplyOptions) ?? new Set<string | undefined>();
    if (saving.has(accountId)) return;
    saving.add(accountId);
    savingReplies.set(publishReplyOptions, saving);
    publishedDraftRef.current = publishReplyOptions;
    try {
      await publishComment(attempt, resetPublishReplyOptions);
    } finally {
      saving.delete(accountId);
    }
  };

  return { setPublishReplyOptions, resetPublishReplyOptions, replyIndex: index, publishReply, publishReplyOptions };
};

export default usePublishReply;
