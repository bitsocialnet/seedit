import { create } from 'zustand';

interface FailedCommentRetryState {
  /**
   * The account comment index of the failed comment being retried, or null. A retry deletes the failed comment
   * and publishes it again, so its page briefly shows another comment or none; the page reads this so it does not
   * take that gap for an abandoned publication and go back.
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
