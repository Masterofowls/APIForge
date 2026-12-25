import { useEffect, useSyncExternalStore } from 'react';
import type { NewVersion } from '../../shared/desktop/bridge';

let found: NewVersion | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function setFoundUpdate(version: NewVersion) {
  found = version;
  for (const listener of listeners) listener();
}

/** The newer version that the program has found by itself. Kept between pages. */
export function useFoundUpdate(): NewVersion | null {
  const desktop = window.desktop;
  useEffect(() => desktop?.on<NewVersion>('update-available', setFoundUpdate), [desktop]);
  return useSyncExternalStore(subscribe, () => found);
}
