import type { AccountComment, Comment } from '@bitsocial/bitsocial-react-hooks';
import { create } from 'zustand';

type Retry = { failed: AccountComment; locationKey: string };

interface FailedCommentRetryState {
  // Buttons can remount or move while the hooks prepare the replacement.
  retrying: Retry[];
  startRetry: (failed: AccountComment, locationKey: string) => void;
  endRetry: (failed: AccountComment) => void;
}

export const isRetrying = (rows: Retry[], comment: Comment) =>
  Boolean(comment.publishAttemptId && rows.some(({ failed }) => failed.accountId === comment.accountId && failed.publishAttemptId === comment.publishAttemptId));

const useFailedCommentRetryStore = create<FailedCommentRetryState>((set) => ({
  retrying: [],
  startRetry: (failed, locationKey) => set((state) => ({ retrying: [...state.retrying, { failed, locationKey }] })),
  endRetry: (failed) => set((state) => ({ retrying: state.retrying.filter((retry) => retry.failed !== failed) })),
}));

export default useFailedCommentRetryStore;
