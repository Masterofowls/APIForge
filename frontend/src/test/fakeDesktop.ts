import { vi } from 'vitest';
import type { DesktopBridge, DesktopState } from '../shared/desktop/bridge';

/** Puts a desktop shell into the page; `emit` sends its events. */
export function fakeDesktop(changes: Partial<DesktopState> = {}) {
  let state: DesktopState = {
    version: '0.4.0',
    settings: { theme: 'system', language: 'ru', closeToTray: true, checkUpdates: true },
    autostart: false,
    hasTray: true,
    canUpdate: true,
    backend: { state: 'ready' },
    ...changes,
  };
  const listeners = new Set<() => void>();
  const events = new Map<string, Set<(payload: never) => void>>();
  const desktop = {
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    on: <T>(event: string, handler: (payload: T) => void) => {
      const handlers = events.get(event) ?? new Set();
      events.set(event, handlers.add(handler));
      return () => void handlers.delete(handler);
    },
    connection: vi.fn<DesktopBridge['connection']>(async () => ({
      url: 'http://127.0.0.1:9000',
      token: 'shell-token',
    })),
    showMenu: vi.fn<DesktopBridge['showMenu']>(async () => {}),
    notify: vi.fn<DesktopBridge['notify']>(async () => {}),
    windowAction: vi.fn<DesktopBridge['windowAction']>(async () => {}),
    saveSettings: vi.fn<DesktopBridge['saveSettings']>(async () => {}),
    setAutostart: vi.fn<DesktopBridge['setAutostart']>(async () => {}),
    openExternal: vi.fn<DesktopBridge['openExternal']>(async () => {}),
    openPreview: vi.fn<DesktopBridge['openPreview']>(async () => {}),
    pickFolder: vi.fn<DesktopBridge['pickFolder']>(async () => null),
    setProgress: vi.fn<DesktopBridge['setProgress']>(async () => {}),
    fileUrl: (path: string) => `http://asset.localhost/${encodeURIComponent(path)}`,
    takeOpened: vi.fn<DesktopBridge['takeOpened']>(async () => []),
    checkUpdate: vi.fn<DesktopBridge['checkUpdate']>(async () => null),
    installUpdate: vi.fn<DesktopBridge['installUpdate']>(async () => {}),
  } satisfies DesktopBridge;
  window.desktop = desktop;
  return {
    desktop,
    emit(event: string, payload?: unknown) {
      for (const handler of events.get(event) ?? []) handler(payload as never);
    },
    update(next: Partial<DesktopState>) {
      state = { ...state, ...next };
      for (const listener of listeners) listener();
    },
  };
}
