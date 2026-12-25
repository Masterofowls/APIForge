import type { MenuAction } from './ActionsMenu';

/** Shows the menu of the system. `false` in a browser, where the page draws its own. */
export function showSystemMenu(actions: MenuAction[], position?: { x: number; y: number }) {
  const desktop = window.desktop;
  if (!desktop) return false;
  const items = actions.map(({ label, disabled, onSelect }) => ({
    label,
    disabled,
    run: onSelect,
  }));
  desktop.showMenu(items, position).catch((error: unknown) => {
    console.error('[desktop] the menu did not open', error);
  });
  return true;
}
