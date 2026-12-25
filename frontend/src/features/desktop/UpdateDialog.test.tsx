import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { fakeDesktop } from '../../test/fakeDesktop';
import { renderPage } from '../../test/renderPage';
import UpdateDialog, { RELEASES_URL } from './UpdateDialog';

afterEach(() => {
  delete window.desktop;
});

function open(shell = fakeDesktop()) {
  renderPage(<UpdateDialog desktop={shell.desktop} onClose={() => {}} />, {});
  return shell;
}

it('installs a new version and shows the progress', async () => {
  const user = userEvent.setup();
  const shell = fakeDesktop();
  shell.desktop.checkUpdate.mockResolvedValue({ version: '0.5.0', notes: null });
  shell.desktop.installUpdate.mockImplementation((onProgress) => {
    onProgress?.(40);
    return new Promise(() => {});
  });
  open(shell);
  await user.click(await screen.findByRole('button', { name: 'Обновить' }));
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
});

it('says when the installed version is the latest', async () => {
  open();
  expect(await screen.findByText('Установлена последняя версия: 0.4.0.')).toBeVisible();
});

it('offers to try again when the check fails', async () => {
  const user = userEvent.setup();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const shell = fakeDesktop();
  shell.desktop.checkUpdate.mockRejectedValueOnce(new Error('offline'));
  open(shell);
  await user.click(await screen.findByRole('button', { name: 'Повторить' }));
  expect(await screen.findByText('Установлена последняя версия: 0.4.0.')).toBeVisible();
});

it('leads to the release page when the installation fails', async () => {
  const user = userEvent.setup();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const shell = fakeDesktop();
  shell.desktop.checkUpdate.mockResolvedValue({ version: '0.5.0', notes: null });
  shell.desktop.installUpdate.mockRejectedValue(new Error('broken'));
  open(shell);
  await user.click(await screen.findByRole('button', { name: 'Обновить' }));
  await user.click(await screen.findByRole('button', { name: 'Открыть страницу релиза' }));
  expect(shell.desktop.openExternal).toHaveBeenCalledWith(RELEASES_URL);
});

it('does not check a copy that cannot update itself', () => {
  const shell = open(fakeDesktop({ canUpdate: false }));
  expect(screen.getByText(/не обновляется изнутри/)).toBeVisible();
  expect(shell.desktop.checkUpdate).not.toHaveBeenCalled();
});
