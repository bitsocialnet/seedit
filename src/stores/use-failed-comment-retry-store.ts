import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import { create } from 'zustand';

interface FailedCommentRetryState {
  // The raw rows survive a remount of the retry buttons. Their original indices also tell
  // the post page which deletions belong to a retry instead of an abandonment.
  retrying: Comment[];
  startRetry: (failed: Comment) => void;
  endRetry: (failed: Comment) => void;
}

const useFailedCommentRetryStore = create<FailedCommentRetryState>((set) => ({
  retrying: [],
  startRetry: (failed) => set((state) => ({ retrying: [...state.retrying, failed] })),
  endRetry: (failed) => set((state) => ({ retrying: state.retrying.filter((row) => row !== failed) })),
}));

export default useFailedCommentRetryStore;
