import { create } from 'zustand';

interface ThemeState {
  theme: string;
  setTheme: (theme: string) => void;
}

const useThemeStore = create<ThemeState>((set) => {
  const systemTheme = window.matchMedia?.('(prefers-color-scheme: dark)');
  const applySystemTheme = ({ matches }: MediaQueryListEvent) => {
    if (!localStorage.getItem('theme')) set({ theme: matches ? 'dark' : 'light' });
  };

  if (systemTheme?.addEventListener) {
    systemTheme.addEventListener('change', applySystemTheme);
  } else {
    systemTheme?.addListener(applySystemTheme);
  }

  return {
    theme: localStorage.getItem('theme') || (systemTheme?.matches ? 'dark' : 'light'),
    setTheme: (theme: string) => {
      localStorage.setItem('theme', theme);
      set({ theme });
    },
  };
});

export default useThemeStore;
