import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { failure, renderPage } from '../../test/renderPage';
import SyncPanel from './SyncPanel';

it('turns the automatic sync on and reports what changed', async () => {
  const saved: unknown[] = [];
  let auto = false;
  renderPage(<SyncPanel />, {
    'GET /github/sync': () => ({ auto, url: null, synced_at: null }),
    'PUT /github/sync': (body) => {
      saved.push(body);
      auto = true;
      return { auto, url: null, synced_at: null };
    },
    'POST /github/sync': () => ({ received: 2, sent: 1, conflicts: 1, url: '', synced_at: '' }),
  });
  const user = userEvent.setup();
  expect(await screen.findByText('Этот компьютер ещё не синхронизировался.')).toBeVisible();
  const toggle = screen.getByRole('switch', { name: /Синхронизировать при запуске/ });
  await user.click(toggle);
  await waitFor(() => expect(toggle).toBeChecked());
  expect(saved).toEqual([{ auto: true }]);
  await user.click(screen.getByRole('button', { name: 'Синхронизировать сейчас' }));
  expect(await screen.findByText(/Изменено в двух местах: 1/)).toBeVisible();
});

it('says why a sync failed', async () => {
  renderPage(<SyncPanel />, {
    'GET /github/sync': () => ({ auto: false, url: null, synced_at: null }),
    'POST /github/sync': () => failure('invalid_sync'),
  });
  await userEvent.click(await screen.findByRole('button', { name: 'Синхронизировать сейчас' }));
  expect(await screen.findByText(/Данные на компьютере не изменены/)).toBeVisible();
});
