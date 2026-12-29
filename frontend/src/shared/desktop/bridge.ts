/** The part of `window.desktop` that this page uses. The desktop shell puts it into the page. */
export type NewVersion = { version: string; notes: string | null };

export type DesktopSettings = {
  theme: 'system' | 'light' | 'dark';
  language: 'system' | 'en' | 'ru';
  closeToTray: boolean;
  checkUpdates: boolean;
};

type Fill = { fill: string; text: string };
export type Accent = { light: Fill; dark: Fill };

export type WindowAction =
  'minimize' | 'maximize' | 'unmaximize' | 'toggle_maximize' | 'is_maximized' | 'close';

export type TerminalMessage = { id: number; data?: string; exit?: boolean };

export type Terminal = {
  open(cols: number, rows: number): Promise<number>;
  write(id: number, data: string): Promise<void>;
  resize(id: number, cols: number, rows: number): Promise<void>;
  close(id: number): Promise<void>;
  listen(handler: (message: TerminalMessage) => void): () => void;
};

export type MenuItem = { label: string; disabled?: boolean; run: () => void };

export type DesktopState = {
  version: string;
  accent?: Accent | null;
  backdrop?: boolean;
  /** The page draws the title bar and the window buttons. */
  customTitleBar?: boolean;
  settings: DesktopSettings;
  /** `null` when the program was built without autostart. */
  autostart: boolean | null;
  hasTray: boolean;
  canUpdate: boolean;
  backend: { state: 'off' | 'starting' | 'ready' | 'restarting' | 'failed' };
};

export type DesktopBridge = {
  getState(): DesktopState;
  subscribe(listener: () => void): () => void;
  on<T>(event: string, handler: (payload: T) => void): () => void;
  showMenu(items: (MenuItem | 'separator')[], position?: { x: number; y: number }): Promise<void>;
  notify(title: string, body?: string): Promise<void>;
  windowAction(action: WindowAction): Promise<unknown>;
  /** Absent when the program was built without a terminal. */
  terminal?: Terminal;
  /** `null` while the backend is not ready. */
  connection(): Promise<{ url: string; token: string } | null>;
  saveSettings(changes: Partial<DesktopSettings>): Promise<void>;
  setAutostart(enabled: boolean): Promise<void>;
  openExternal(url: string): Promise<void>;
  /** A web address in a window of the program. */
  openPreview(url: string): Promise<void>;
  /** `null` when the user closed the window without choosing. */
  pickFolder(): Promise<string | null>;
  setProgress(percent: number | null): Promise<void>;
  /** An address for `fetch` that reads the file. */
  fileUrl(path: string): string;
  /** Files the program was asked to open since the last call. */
  takeOpened(): Promise<string[]>;
  checkUpdate(): Promise<NewVersion | null>;
  installUpdate(onProgress?: (percent: number) => void): Promise<void>;
};

declare global {
  interface Window {
    desktop?: DesktopBridge;
  }
}
