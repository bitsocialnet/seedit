import { create } from 'zustand';

type BugReportDraft = {
  message: string;
  unconfirmed?: boolean;
  screenshots: { id: number; file: File }[];
  setMessage: (message: string) => void;
  addScreenshots: (files: File[]) => void;
  removeScreenshot: (id: number) => void;
  clearDraft: () => void;
};

// Keep unsent text and the original files in this tab only. Preview URLs,
// diagnostics and any in-flight challenge belong to the open dialog.
const useBugReportDraftStore = create<BugReportDraft>((set, _get, store) => {
  let nextId = 0;
  return {
    message: '',
    unconfirmed: false,
    screenshots: [],
    setMessage: (message) => set({ message, unconfirmed: false }),
    addScreenshots: (files) => set(({ screenshots }) => ({ screenshots: [...screenshots, ...files.map((file) => ({ file, id: nextId++ }))] })),
    removeScreenshot: (id) => set(({ screenshots }) => ({ screenshots: screenshots.filter((item) => item.id !== id) })),
    clearDraft: () => set(store.getInitialState()),
  };
});

export default useBugReportDraftStore;
