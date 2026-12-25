import type { MouseEvent } from 'react';

export function openLink(event: MouseEvent<HTMLAnchorElement>) {
  if (!window.desktop) return;
  // The program window must not leave its own page.
  event.preventDefault();
  window.desktop.openExternal(event.currentTarget.href).catch((error: unknown) => {
    console.error('[link] the address was not opened', error);
  });
}
