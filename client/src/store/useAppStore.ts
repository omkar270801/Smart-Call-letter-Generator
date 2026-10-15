import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { CallLetterData, User } from '@/types';
import { DEFAULT_LETTER_DATA } from '@/data/template';

interface AppState {
  user: User | null;
  theme: 'light' | 'dark';
  letterData: CallLetterData;
  isDirty: boolean;
  lastSaved: string | null;
  activeTemplateId: string | null;
  setUser: (user: User | null) => void;
  setTheme: (theme: 'light' | 'dark') => void;
  toggleTheme: () => void;
  setLetterData: (data: Partial<CallLetterData>) => void;
  resetLetterData: () => void;
  loadLetterData: (data: CallLetterData) => void;
  setDirty: (dirty: boolean) => void;
  setLastSaved: (time: string) => void;
  setActiveTemplateId: (id: string | null) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      user: null,
      theme: 'light',
      letterData: { ...DEFAULT_LETTER_DATA } as CallLetterData,
      isDirty: false,
      lastSaved: null,
      activeTemplateId: null,
      setUser: (user) => set({ user }),
      setTheme: (theme) => set({ theme }),
      toggleTheme: () =>
        set((state) => {
          const newTheme = state.theme === 'light' ? 'dark' : 'light';
          document.documentElement.classList.toggle('dark', newTheme === 'dark');
          return { theme: newTheme };
        }),
      setLetterData: (data) =>
        set((state) => ({
          letterData: { ...state.letterData, ...data },
          isDirty: true,
        })),
      resetLetterData: () =>
        set({ letterData: { ...DEFAULT_LETTER_DATA } as CallLetterData, isDirty: false }),
      loadLetterData: (data) => {
        const { id, ...letter } = data;
        set({
          letterData: { ...DEFAULT_LETTER_DATA, ...letter, _id: data._id || id } as CallLetterData,
          isDirty: false,
        });
      },
      setDirty: (dirty) => set({ isDirty: dirty }),
      setLastSaved: (time) => set({ lastSaved: time, isDirty: false }),
      setActiveTemplateId: (id) => set({ activeTemplateId: id }),
    }),
    {
      name: 'call-letter-store',
      partialize: (state) => ({ theme: state.theme, user: state.user }),
    }
  )
);
