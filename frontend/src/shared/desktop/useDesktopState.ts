import { useCallback, useSyncExternalStore } from 'react';
import type { DesktopState } from './bridge';

/** `null` in a browser. */
export function useDesktopState(): DesktopState | null {
  const subscribe = useCallback(
    (listener: () => void) => window.desktop?.subscribe(listener) ?? (() => {}),
    [],
  );
  return useSyncExternalStore(subscribe, () => window.desktop?.getState() ?? null);
}
