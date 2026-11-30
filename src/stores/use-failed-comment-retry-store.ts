import { create } from 'zustand';

interface FailedCommentRetryState {
  /**
   * The account comment index of the failed comment being retried, or null. A retry publishes the failed comment
   * again and then deletes it, so its page briefly shows another comment; the page reads this so it does not take
   * that gap for an abandoned publication and go back.
   */
  retryingAccountCommentIndex: number | null;
  startRetry: (accountCommentIndex: number) => void;
  endRetry: () => void;
}

const useFailedCommentRetryStore = create<FailedCommentRetryState>((set) => ({
  retryingAccountCommentIndex: null,
  startRetry: (accountCommentIndex) => set({ retryingAccountCommentIndex: accountCommentIndex }),
  endRetry: () => set({ retryingAccountCommentIndex: null }),
}));

export default useFailedCommentRetryStore;
