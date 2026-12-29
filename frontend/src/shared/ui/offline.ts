import { useSyncExternalStore } from 'react';

const KEY = 'apiforge.offline';
const listeners = new Set<() => void>();
let chosen = localStorage.getItem(KEY) === 'yes';

function subscribe(changed: () => void) {
  listeners.add(changed);
  window.addEventListener('online', changed);
  window.addEventListener('offline', changed);
  return () => {
    listeners.delete(changed);
    window.removeEventListener('online', changed);
    window.removeEventListener('offline', changed);
  };
}

export function chooseOffline(value: boolean) {
  chosen = value;
  localStorage.setItem(KEY, value ? 'yes' : 'no');
  for (const listener of listeners) listener();
}

/** `noNetwork` comes from the system; `manual` is the switch of the user. */
export function useOffline() {
  const noNetwork = useSyncExternalStore(subscribe, () => !navigator.onLine);
  const manual = useSyncExternalStore(subscribe, () => chosen);
  return { offline: noNetwork || manual, noNetwork, manual };
}
