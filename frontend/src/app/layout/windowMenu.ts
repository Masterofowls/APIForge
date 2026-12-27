import type { TFunction } from 'i18next';
import type { WindowAction } from '../../shared/desktop/bridge';

export function windowAction(action: WindowAction) {
  return (window.desktop?.windowAction(action) ?? Promise.resolve()).catch((error: unknown) => {
    console.error('[desktop] the window did not react', error);
  });
}

/** Open tabs and their drafts are stored, so they come back after it. */
export function reloadPage() {
  window.location.reload();
}

/**
 * Reload and, with an own title bar, restore, minimize, maximize and close as in other
 * programs of the system.
 */
export function showWindowMenu(
  t: TFunction,
  position?: { x: number; y: number },
  customTitleBar = true,
) {
  const reload = { label: t('app.reload'), disabled: false, run: reloadPage };
  void (async () => {
    if (!customTitleBar) {
      await window.desktop?.showMenu([reload], position);
      return;
    }
    const maximized = (await windowAction('is_maximized')) === true;
    const item = (label: string, action: WindowAction, disabled = false) => ({
      label: t(label),
      disabled,
      run: () => void windowAction(action),
    });
    await window.desktop?.showMenu(
      [
        reload,
        'separator',
        item('window.restore', 'unmaximize', !maximized),
        item('window.minimize', 'minimize'),
        item('window.maximize', 'maximize', maximized),
        'separator',
        item('common.close', 'close'),
      ],
      position,
    );
  })();
}
