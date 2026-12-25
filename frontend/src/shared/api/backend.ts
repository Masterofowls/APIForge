type BackendConfig = { baseUrl: string; token: string };

let config: BackendConfig | null = null;

/** The address and the token come from Vite variables. */
export function connectBackend(): void {
  config ??= {
    baseUrl: import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:8000',
    token: import.meta.env.VITE_API_TOKEN ?? 'local-development-token',
  };
}

export function backendConfig(): BackendConfig {
  if (!config) throw new Error('The backend is not connected yet');
  return config;
}
