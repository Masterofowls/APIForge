import type { TFunction } from 'i18next';
import type { WindowAction } from '../../shared/desktop/bridge';

export function windowAction(action: WindowAction) {
  return (window.desktop?.windowAction(action) ?? Promise.resolve()).catch((error: unknown) => {
    console.error('[desktop] the window did not react', error);
  });
}

/** Restore, minimize, maximize and close, as in other programs of the system. */
export function showWindowMenu(t: TFunction, position?: { x: number; y: number }) {
  void (async () => {
    const maximized = (await windowAction('is_maximized')) === true;
    const item = (label: string, action: WindowAction, disabled = false) => ({
      label: t(label),
      disabled,
      run: () => void windowAction(action),
    });
    await window.desktop?.showMenu(
      [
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
