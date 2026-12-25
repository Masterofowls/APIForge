import { Channel, invoke } from '@tauri-apps/api/core';

export type UpdateStatus = {
  currentVersion: string;
  newVersion: string | null;
  canInstall: boolean;
};

export const checkUpdate = () => invoke<UpdateStatus>('check_update');

export const openReleasePage = () => invoke<void>('open_release_page');

/** Resolves shortly before the application restarts. */
export function installUpdate(onProgress: (percent: number) => void): Promise<void> {
  return invoke<void>('install_update', { onProgress: new Channel<number>(onProgress) });
}
