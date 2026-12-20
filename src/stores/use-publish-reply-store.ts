import { PublishCommentOptions } from '@bitsocial/bitsocial-react-hooks';
import { ChallengeVerification, Comment } from '@bitsocial/bitsocial-react-hooks';
import { create } from 'zustand';
import { alertChallengeVerificationFailed } from '../lib/utils/challenge-utils';
import { getCommentCommunityAddress } from '../lib/utils/comment-utils';

type ReplyState = {
  publishReplyOptions: PublishCommentOptions;
  setReplyStore: (comment: Comment) => void;
  resetReplyStore: (parentCid: string) => void;
};

const usePublishReplyStore = create<ReplyState>((set) => ({
  publishReplyOptions: {},
  setReplyStore: (comment: Comment) =>
    set((state) => {
      const { parentCid, content, link, spoiler, nsfw } = comment;
      const communityAddress = getCommentCommunityAddress(comment);
      const publishCommentOptions = {
        communityAddress,
        parentCid,
        postCid: comment?.postCid || parentCid,
        content,
        link,
        spoiler,
        nsfw,
        onChallengeVerification: (challengeVerification: ChallengeVerification, comment: Comment) => {
          alertChallengeVerificationFailed(challengeVerification, comment);
        },
        onError: (error: Error) => {
          console.error(error);
          alert(error.message);
        },
      };
      return {
        publishReplyOptions: { ...state.publishReplyOptions, [parentCid]: publishCommentOptions },
      };
    }),

  resetReplyStore: (parentCid) =>
    set((state) => ({
      publishReplyOptions: { ...state.publishReplyOptions, [parentCid]: undefined },
    })),
}));

export default usePublishReplyStore;
