import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { renderPage } from '../test/renderPage';
import RunPage from './RunPage';

const result = {
  id: 1,
  request_name: 'Остатки',
  method: 'GET',
  url: 'http://x/stock',
  status_code: 503,
  duration_ms: 12,
  passed: false,
  error: null,
  assertions: [
    {
      type: 'status',
      target: '',
      operator: 'equals',
      expected: '200',
      actual: '503',
      passed: false,
      problem: null,
    },
    {
      type: 'header',
      target: 'X-Id',
      operator: 'exists',
      expected: '',
      actual: null,
      passed: false,
      problem: null,
    },
  ],
};
const run = {
  id: 'r',
  collection_name: 'Склад',
  environment_name: null,
  status: 'running',
  total: 1,
  passed: 0,
  failed: 0,
  duration_ms: 0,
  started_at: '2026-12-25T03:00:00Z',
  results: [] as unknown[],
};

it('follows a run until it ends and explains the failure', async () => {
  let requests = 0;
  renderPage(
    <RunPage />,
    {
      'GET /runs/r': () => {
        requests += 1;
        return requests === 1 ? run : { ...run, status: 'failed', failed: 1, results: [result] };
      },
    },
    '/runs/:runId',
    '/runs/r',
  );
  expect(await screen.findByRole('button', { name: 'Остановить прогон' })).toBeVisible();
  expect(await screen.findByText('Получено: 503', {}, { timeout: 3000 })).toBeVisible();
  expect(screen.getByText('Значения нет в ответе')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Остановить прогон' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Удалить прогон' })).toBeVisible();
});
