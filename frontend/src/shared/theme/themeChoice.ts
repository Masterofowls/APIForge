import { useSyncExternalStore } from 'react';
import { useColorScheme } from '@mui/material/styles';
import { findTheme } from './themes';

const KEY = 'apiforge.theme';
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function setThemeChoice(id: string) {
  localStorage.setItem(KEY, id);
  for (const listener of listeners) listener();
}

/** The stored theme id, `system`, or `null` while nothing was chosen. */
export function useStoredTheme() {
  return useSyncExternalStore(subscribe, () => localStorage.getItem(KEY));
}

/** The theme in use and the way to choose another one. */
export function useThemeChoice() {
  const stored = useStoredTheme();
  const { mode, setMode } = useColorScheme();
  const fromMode = mode === 'light' || mode === 'dark' ? `apiforge-${mode}` : 'system';
  return {
    id: stored ?? fromMode,
    choose(id: string) {
      setThemeChoice(id);
      setMode(findTheme(id)?.mode ?? 'system');
    },
  };
}
