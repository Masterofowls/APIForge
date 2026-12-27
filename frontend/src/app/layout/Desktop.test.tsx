import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TFunction } from 'i18next';
import { afterEach, expect, it, vi } from 'vitest';
import ActionsMenu from '../../shared/ui/ActionsMenu';
import { resetOverlays } from '../../shared/ui/overlays';
import { fakeDesktop } from '../../test/fakeDesktop';
import { renderPage } from '../../test/renderPage';
import AppShortcuts from './AppShortcuts';
import WindowControls from './WindowControls';
import { showWindowMenu } from './windowMenu';

afterEach(() => {
  delete window.desktop;
  resetOverlays();
  localStorage.clear();
});

it('moves and closes the window from the title bar of the page', async () => {
  const user = userEvent.setup();
  const shell = fakeDesktop({ customTitleBar: true });
  renderPage(<WindowControls />, {});
  for (const name of ['Свернуть', 'Развернуть', 'Закрыть']) {
    await user.click(screen.getByRole('button', { name }));
  }
  const actions = shell.desktop.windowAction.mock.calls.flat();
  expect(actions.filter((action) => action !== 'is_maximized')).toEqual([
    'minimize',
    'toggle_maximize',
    'close',
  ]);
});

it('leaves the title bar to the system when the shell does', () => {
  fakeDesktop();
  renderPage(<WindowControls />, {});
  expect(screen.queryByRole('button', { name: 'Свернуть' })).not.toBeInTheDocument();
});

it('shows the menu of the system', async () => {
  const user = userEvent.setup();
  const shell = fakeDesktop();
  const onSelect = vi.fn();
  renderPage(<ActionsMenu label="Действия" actions={[{ label: 'Копия', onSelect }]} />, {});
  await user.click(screen.getByRole('button', { name: 'Действия' }));
  const [items] = shell.desktop.showMenu.mock.calls[0];
  const [first] = items;
  if (first !== 'separator') first.run();
  expect(onSelect).toHaveBeenCalledOnce();
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
});

it('opens files, the settings and the command palette from the keyboard', async () => {
  const user = userEvent.setup();
  renderPage(<AppShortcuts />, {});
  const click = vi.spyOn(screen.getByTestId('open-file'), 'click');
  fireEvent.keyDown(window, { code: 'KeyO', ctrlKey: true });
  expect(click).toHaveBeenCalledOnce();
  fireEvent.change(screen.getByTestId('open-file'), { target: { files: [] } });

  fireEvent.keyDown(window, { code: 'KeyP', ctrlKey: true, shiftKey: true });
  await user.type(screen.getByRole('combobox', { name: 'Введите команду' }), 'настро');
  expect(screen.getAllByRole('option')).toHaveLength(1);
  await user.keyboard('{Enter}');
  expect(await screen.findByRole('dialog', { name: 'Настройки' })).toBeVisible();
});

it('previews color themes and returns to the old one on Escape', async () => {
  const user = userEvent.setup();
  renderPage(<AppShortcuts />, {});
  fireEvent.keyDown(window, { key: 'F1' });
  await user.type(screen.getByRole('combobox'), 'цветовая');
  await user.keyboard('{Enter}');
  await user.type(screen.getByRole('combobox'), '{ArrowDown}{ArrowDown}');
  expect(localStorage.getItem('apiforge.theme')).not.toBe('system');
  await user.keyboard('{Escape}');
  expect(localStorage.getItem('apiforge.theme')).toBe('system');
});

it('offers restore, minimize and close in the menu of the window', async () => {
  const shell = fakeDesktop({ customTitleBar: true });
  showWindowMenu(((key: string) => key) as TFunction);
  await waitFor(() => expect(shell.desktop.showMenu).toHaveBeenCalled());
  const [items] = shell.desktop.showMenu.mock.calls[0];
  const labels = items.map((item) => (item === 'separator' ? item : item.label));
  expect(labels).toEqual([
    'app.reload',
    'separator',
    'window.restore',
    'window.minimize',
    'window.maximize',
    'separator',
    'common.close',
  ]);
});

it('offers only the reload where the system draws the title bar', async () => {
  const shell = fakeDesktop();
  showWindowMenu(((key: string) => key) as TFunction, undefined, false);
  await waitFor(() => expect(shell.desktop.showMenu).toHaveBeenCalled());
  const [items] = shell.desktop.showMenu.mock.calls[0];
  expect(items.map((item) => (item === 'separator' ? item : item.label))).toEqual(['app.reload']);
});
