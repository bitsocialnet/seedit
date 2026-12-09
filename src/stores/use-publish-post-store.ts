import { create } from 'zustand';
import { Comment, CommentGalleryItem, Crosspost, PublishCommentOptions } from '@bitsocial/bitsocial-react-hooks';
import { alertChallengeVerificationFailed } from '../lib/utils/challenge-utils';
import { getCommentCommunityAddress } from '../lib/utils/comment-utils';

type SubmitState = {
  communityAddress: string | undefined;
  title: string | undefined;
  content: string | undefined;
  link: string | undefined;
  spoiler: boolean | undefined;
  nsfw: boolean | undefined;
  crosspost: Crosspost | undefined;
  /** The post's media after its link. A post has no gallery rather than an empty one. */
  gallery: CommentGalleryItem[] | undefined;
  publishCommentOptions: PublishCommentOptions;
  /**
   * Set while an upload form waits for the media uploads that fill in the draft: 'link' for files that start an empty
   * draft, 'gallery' for files added to a draft that already has media, which the gallery field takes. Not part of the
   * draft, so a reset keeps it.
   */
  mediaUpload: 'link' | 'gallery' | undefined;
  setPublishPostStore: (comment: Comment) => void;
  setMediaUpload: (mediaUpload: 'link' | 'gallery' | undefined) => void;
  resetPublishPostStore: () => void;
};

const usePublishPostStore = create<SubmitState>((set) => ({
  communityAddress: undefined,
  title: undefined,
  content: undefined,
  link: undefined,
  spoiler: undefined,
  nsfw: undefined,
  crosspost: undefined,
  gallery: undefined,
  publishCommentOptions: {},
  mediaUpload: undefined,
  setPublishPostStore: (comment) =>
    set((state) => {
      const nextState = { ...state };
      const commentCommunityAddress = getCommentCommunityAddress(comment);
      const { title, content, link, spoiler, nsfw, crosspost } = comment;

      if (commentCommunityAddress !== undefined) nextState.communityAddress = commentCommunityAddress;
      if (title !== undefined) nextState.title = title;
      if (content !== undefined) nextState.content = content || undefined;
      if (link !== undefined) nextState.link = link || undefined;
      if (spoiler !== undefined) nextState.spoiler = spoiler || undefined;
      if (nsfw !== undefined) nextState.nsfw = nsfw || undefined;
      if ('crosspost' in comment) nextState.crosspost = crosspost;
      if ('gallery' in comment) nextState.gallery = comment.gallery?.length ? comment.gallery : undefined;

      nextState.publishCommentOptions = {
        communityAddress: nextState.communityAddress,
        title: nextState.title,
        content: nextState.content,
        link: nextState.link,
        spoiler: nextState.spoiler,
        nsfw: nextState.nsfw,
        crosspost: nextState.crosspost,
        ...(nextState.gallery ? { gallery: nextState.gallery } : {}),
        onChallengeVerification: alertChallengeVerificationFailed,
        onError: (error: Error) => {
          console.error(error);
          alert(error.message);
        },
      };

      return nextState;
    }),
  setMediaUpload: (mediaUpload) => set({ mediaUpload }),
  resetPublishPostStore: () =>
    set({
      communityAddress: undefined,
      title: undefined,
      content: undefined,
      link: undefined,
      spoiler: undefined,
      nsfw: undefined,
      crosspost: undefined,
      gallery: undefined,
      publishCommentOptions: {},
    }),
}));

export default usePublishPostStore;
