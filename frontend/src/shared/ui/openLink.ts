import type { MouseEvent } from 'react';

export function openLink(event: MouseEvent<HTMLAnchorElement>) {
  if (!window.desktop) return;
  // The program window must not leave its own page.
  event.preventDefault();
  window.desktop.openExternal(event.currentTarget.href).catch((error: unknown) => {
    console.error('[link] the address was not opened', error);
  });
}

/** Opens an address in the browser of the system. */
export function openExternal(url: string) {
  if (!window.desktop) {
    window.open(url, '_blank', 'noopener');
    return;
  }
  window.desktop.openExternal(url).catch((error: unknown) => {
    console.error('[link] the address was not opened', error);
  });
}
