import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import SettingsDialog from '../../app/layout/SettingsDialog';
import { connectBackend, backendConfig } from '../../shared/api/backend';
import { fakeDesktop } from '../../test/fakeDesktop';
import { renderPage } from '../../test/renderPage';
import DesktopBridgeEffects from './DesktopBridgeEffects';

const noRuns = { 'GET /projects/p/runs': () => ({ items: [], total: 0 }) };

afterEach(() => {
  delete window.desktop;
});

it('takes the address and the token of the backend from the shell and follows a restart', async () => {
  const shell = fakeDesktop();
  await connectBackend();
  expect(backendConfig()).toEqual({ baseUrl: 'http://127.0.0.1:9000', token: 'shell-token' });
  shell.desktop.connection.mockResolvedValue({ url: 'http://127.0.0.1:9001', token: 'next' });
  shell.update({ backend: { state: 'ready' } });
  await waitFor(() => expect(backendConfig().token).toBe('next'));
});

it('reports a backend that did not start', async () => {
  const shell = fakeDesktop({ backend: { state: 'failed' } });
  shell.desktop.connection.mockResolvedValue(null);
  await expect(connectBackend()).rejects.toThrow('did not start');
});

it('saves the settings of the window and shows a found update', async () => {
  const user = userEvent.setup();
  const shell = fakeDesktop();
  renderPage(<SettingsDialog onClose={() => {}} />, {});
  act(() => shell.emit('update-available', { version: '0.5.0', notes: null }));
  await user.click(screen.getByRole('tab', { name: 'Программа' }));
  await user.click(screen.getByRole('switch', { name: 'Закрывать в трей' }));
  expect(shell.desktop.saveSettings).toHaveBeenCalledWith({ closeToTray: false });
  await user.click(screen.getByRole('switch', { name: 'Запускать при входе в систему' }));
  expect(shell.desktop.setAutostart).toHaveBeenCalledWith(true);
  expect(screen.getByRole('button', { name: 'Обновить до 0.5.0' })).toBeVisible();
});

it('tells the shell the theme and the language', () => {
  const shell = fakeDesktop();
  renderPage(<DesktopBridgeEffects />, noRuns);
  expect(shell.desktop.saveSettings).toHaveBeenCalledWith({ theme: 'system', language: 'ru' });
});

it('imports a file that the system opened', async () => {
  const shell = fakeDesktop();
  shell.desktop.takeOpened.mockResolvedValueOnce(['C:\\tmp\\orders.json']);
  const sent: unknown[] = [];
  const imported = {
    collection_id: 'c',
    collection_name: 'Возвраты',
    requests: 1,
    environment_id: null,
    environment_name: null,
    warnings: [],
  };
  renderPage(<DesktopBridgeEffects />, {
    ...noRuns,
    'POST /projects/p/import': (body) => {
      sent.push(body);
      return imported;
    },
  });
  const backend = window.fetch;
  // The file is read with a plain address, the server is asked with a `Request`.
  const file = { ok: true, blob: async () => new Blob(['{"info":1}']) };
  vi.stubGlobal('fetch', async (input: Request | string) =>
    typeof input === 'string' ? file : backend(input),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('Коллекция «Возвраты» импортирована');
  expect(sent).toEqual([{ content: '{"info":1}' }]);
});

it('shows the progress of a run on the taskbar', async () => {
  const shell = fakeDesktop();
  const run = { id: 'run', status: 'running', total: 4, results: [{}] };
  renderPage(<DesktopBridgeEffects />, {
    'GET /projects/p/runs': () => ({ items: [run], total: 1 }),
    'GET /runs/run': () => run,
  });
  await waitFor(() => expect(shell.desktop.setProgress).toHaveBeenCalledWith(25));
});

it('notifies about a run that ended while the window was not in front', async () => {
  const shell = fakeDesktop();
  vi.spyOn(document, 'hasFocus').mockReturnValue(false);
  const run = { id: 'run', collection_name: 'Заказы', total: 2, passed: 1, results: [] };
  let status = 'running';
  renderPage(<DesktopBridgeEffects />, {
    'GET /projects/p/runs': () => ({ items: [{ ...run, status: 'running' }], total: 1 }),
    'GET /runs/run': () => ({ ...run, status }),
  });
  await waitFor(() => expect(shell.desktop.setProgress).toHaveBeenCalled());
  status = 'failed';
  await waitFor(
    () =>
      expect(shell.desktop.notify).toHaveBeenCalledWith(
        'Прогон «Заказы» не пройден',
        'Успешных запросов: 1 из 2',
      ),
    { timeout: 3000 },
  );
});

it('offers a newer version right after the start', async () => {
  const shell = fakeDesktop();
  shell.desktop.checkUpdate.mockResolvedValue({ version: '0.5.0', notes: null });
  renderPage(<DesktopBridgeEffects />, noRuns);
  expect(await screen.findByRole('button', { name: 'Обновить' })).toBeVisible();
});

it('does not check at start when the user turned it off', () => {
  const shell = fakeDesktop({
    settings: { theme: 'system', language: 'ru', closeToTray: true, checkUpdates: false },
  });
  renderPage(<DesktopBridgeEffects />, noRuns);
  expect(shell.desktop.checkUpdate).not.toHaveBeenCalled();
});
