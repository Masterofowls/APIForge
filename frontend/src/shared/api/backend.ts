import type { DesktopBridge } from '../desktop/bridge';

type BackendConfig = { baseUrl: string; token: string };

const RETRY_MS = 250;

let config: BackendConfig | null = null;

/**
 * In the desktop program the address and the token come from the shell, in a
 * browser from Vite variables.
 */
export function connectBackend(): Promise<void> | void {
  if (window.desktop) return connectShell(window.desktop);
  config ??= {
    baseUrl: import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:8000',
    token: import.meta.env.VITE_API_TOKEN ?? 'local-development-token',
  };
}

async function readConnection(desktop: DesktopBridge): Promise<boolean> {
  const connection = await desktop.connection();
  if (connection) config = { baseUrl: connection.url, token: connection.token };
  return connection !== null;
}

async function connectShell(desktop: DesktopBridge): Promise<void> {
  while (!(await readConnection(desktop))) {
    if (desktop.getState().backend.state === 'failed') {
      throw new Error('The backend did not start');
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
  }
  // A restarted backend listens on another port and has another token.
  desktop.subscribe(() => {
    readConnection(desktop).catch((error: unknown) => {
      console.error('[backend] the new address is not available', error);
    });
  });
}

export function backendConfig(): BackendConfig {
  if (!config) throw new Error('The backend is not connected yet');
  return config;
}
