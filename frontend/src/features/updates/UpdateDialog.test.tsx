import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { renderPage } from '../../test/renderPage';
import { checkUpdate, installUpdate, openReleasePage } from '../../shared/api/updates';
import UpdateDialog from './UpdateDialog';

vi.mock('../../shared/api/updates');

const found = { currentVersion: '0.1.0', newVersion: '0.2.0', canInstall: true };

beforeEach(() => {
  vi.mocked(checkUpdate).mockReset();
  vi.mocked(installUpdate).mockReset();
  vi.mocked(openReleasePage).mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

it('retries a failed check and reports the latest version', async () => {
  vi.mocked(checkUpdate)
    .mockRejectedValueOnce('offline')
    .mockResolvedValueOnce({ ...found, newVersion: null });
  const user = userEvent.setup();
  renderPage(<UpdateDialog onClose={() => {}} />, {});
  expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось проверить');
  await user.click(screen.getByRole('button', { name: 'Повторить' }));
  expect(await screen.findByText('Установлена последняя версия: 0.1.0.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Обновить' })).not.toBeInTheDocument();
});

it('shows the progress and lets the user try again after a failure', async () => {
  vi.mocked(checkUpdate).mockResolvedValue(found);
  let report: (percent: number) => void = () => {};
  let fail: (reason: string) => void = () => {};
  vi.mocked(installUpdate).mockImplementation((onProgress) => {
    report = onProgress;
    return new Promise((_resolve, reject) => {
      fail = reject;
    });
  });
  const user = userEvent.setup();
  const onClose = vi.fn();
  renderPage(<UpdateDialog onClose={onClose} />, {});
  await user.click(await screen.findByRole('button', { name: 'Обновить' }));
  act(() => report(40));
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
  await user.keyboard('{Escape}');
  expect(onClose).not.toHaveBeenCalled();
  act(() => report(100));
  expect(screen.getByText('Обновление устанавливается…')).toBeVisible();
  await act(async () => fail('wrong signature'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось установить');
  expect(screen.getByRole('button', { name: 'Обновить' })).toBeEnabled();
});

it('sends the portable version to the release page', async () => {
  vi.mocked(checkUpdate).mockResolvedValue({ ...found, canInstall: false });
  vi.mocked(openReleasePage).mockResolvedValue();
  const user = userEvent.setup();
  renderPage(<UpdateDialog onClose={() => {}} />, {});
  await user.click(await screen.findByRole('button', { name: 'Открыть страницу релиза' }));
  await waitFor(() => expect(openReleasePage).toHaveBeenCalledOnce());
  expect(screen.queryByRole('button', { name: 'Обновить' })).not.toBeInTheDocument();
});
