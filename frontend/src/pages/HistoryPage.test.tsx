import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { emptySpec } from '../features/requests/spec';
import { renderPage } from '../test/renderPage';
import HistoryPage from './HistoryPage';

const item = {
  id: 7,
  source: 'manual',
  request_name: 'Список',
  method: 'GET',
  url: 'http://x/orders',
  status_code: 200,
  duration_ms: 12,
  size: 10,
  created_at: '2026-12-25T03:00:00Z',
};

it('opens an entry as a draft', async () => {
  const user = userEvent.setup();
  renderPage(
    <HistoryPage />,
    {
      'GET /projects/p/history': () => ({ items: [item], total: 1 }),
      'GET /history/7': () => ({ ...item, spec: emptySpec(), body_omitted: true }),
    },
    '/history',
  );
  await user.click(await screen.findByRole('button', { name: /http:\/\/x\/orders/ }));
  expect(await screen.findByText('path: /requests')).toBeVisible();
  expect(screen.getByRole('alert')).toBeVisible();
});

it('clears the history after a confirmation', async () => {
  let items = [item];
  const user = userEvent.setup();
  renderPage(<HistoryPage />, {
    'GET /projects/p/history': () => ({ items, total: items.length }),
    'DELETE /projects/p/history': () => {
      items = [];
      return null;
    },
  });
  await screen.findByText('http://x/orders');
  await user.click(screen.getByRole('button', { name: 'Очистить' }));
  const dialog = await screen.findByRole('dialog');
  await user.click(within(dialog).getByRole('button', { name: 'Очистить' }));
  await waitFor(() => expect(screen.queryByText('http://x/orders')).not.toBeInTheDocument());
});

it('opens the comparison of two chosen answers, the older one first', async () => {
  const user = userEvent.setup();
  const items = [{ ...item, id: 8, created_at: '2026-12-25T04:00:00Z', status_code: 500 }, item];
  renderPage(
    <HistoryPage />,
    { 'GET /projects/p/history': () => ({ items, total: 2 }) },
    '/history',
  );
  const boxes = await screen.findAllByRole('checkbox', { name: /Выбрать для сравнения/ });
  const compare = screen.getByRole('button', { name: 'Сравнить' });
  await user.click(boxes[0]);
  expect(compare).toBeDisabled();
  await user.click(boxes[1]);
  await user.click(compare);
  expect(await screen.findByText('path: /history/compare?left=7&right=8')).toBeVisible();
});
