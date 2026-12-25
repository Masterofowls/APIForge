import { invoke, isTauri } from '@tauri-apps/api/core';

type BackendConfig = { baseUrl: string; token: string };

let config: BackendConfig | null = null;

/** The desktop shell knows the port and the token; in a browser they come from Vite variables. */
export async function connectBackend(): Promise<void> {
  if (config) return;
  config = isTauri()
    ? await invoke<BackendConfig>('backend_config')
    : {
        baseUrl: import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:8000',
        token: import.meta.env.VITE_API_TOKEN ?? 'local-development-token',
      };
}

export function backendConfig(): BackendConfig {
  if (!config) throw new Error('The backend is not connected yet');
  return config;
}
