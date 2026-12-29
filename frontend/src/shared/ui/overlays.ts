import { useSyncExternalStore } from 'react';

/** What lies over the pages: the command palette, the settings, the help and the terminal panel. */
export type HelpSection = 'help' | 'codes' | 'faq' | 'about';
export type Overlays = {
  palette: 'commands' | 'themes' | null;
  settings: boolean;
  // `login` starts the sign-in at once.
  github: 'account' | 'login' | null;
  help: HelpSection | null;
  scan: boolean;
  assistant: boolean;
  terminal: boolean;
};

const closed: Overlays = {
  palette: null,
  settings: false,
  github: null,
  help: null,
  scan: false,
  assistant: false,
  terminal: false,
};
let state = closed;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function setOverlays(changes: Partial<Overlays>) {
  state = { ...state, ...changes };
  for (const listener of listeners) listener();
}

export function toggleTerminal() {
  setOverlays({ terminal: !state.terminal });
}

export function resetOverlays() {
  setOverlays(closed);
}

export function useOverlays() {
  return useSyncExternalStore(subscribe, () => state);
}
