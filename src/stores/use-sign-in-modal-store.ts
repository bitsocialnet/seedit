import { create } from 'zustand';

export type SignInModalMode = 'signup' | 'login' | 'credentials' | 'import';

type SignInModalState = {
  mode: SignInModalMode | undefined;
  open: (mode?: SignInModalMode) => void;
  close: () => void;
};

/** The sign-up / log-in dialog, opened from the header or by any action that needs a signed-in account. */
const useSignInModalStore = create<SignInModalState>((set) => ({
  mode: undefined,
  open: (mode = 'signup') => set({ mode }),
  close: () => set({ mode: undefined }),
}));

export default useSignInModalStore;
