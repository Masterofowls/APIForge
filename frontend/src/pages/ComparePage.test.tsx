import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { renderPage } from '../test/renderPage';
import ComparePage from './ComparePage';

const entry = (id: string, status: number, response: object | null) => ({
  id,
  method: 'GET',
  url: 'http://x/orders',
  status_code: status,
  duration_ms: 12,
  size: 10,
  created_at: '2026-12-25T03:00:00Z',
  response,
});

const open = (left: object, right: object) =>
  renderPage(
    <ComparePage />,
    { 'GET /history/a': () => left, 'GET /history/b': () => right },
    '/history/compare',
    '/history/compare?left=a&right=b',
  );

it('shows only the headers that differ', async () => {
  const headers = (tag: string) => [
    ['Server', 'x'],
    ['ETag', tag],
  ];
  const body = '{"a":1}';
  open(
    entry('a', 200, { headers: headers('one'), body, truncated: false }),
    entry('b', 404, { headers: headers('two'), body, truncated: true }),
  );
  expect(await screen.findByRole('row', { name: 'etag one two' })).toBeVisible();
  expect(screen.getByRole('row', { name: 'Ответ 200 404' })).toBeVisible();
  expect(screen.queryByText('server')).not.toBeInTheDocument();
  expect(screen.getByText('Тела ответов совпадают.')).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('до 256');
});

it('explains why a body is missing', async () => {
  open(entry('a', 200, null), entry('b', 200, null));
  expect(await screen.findByRole('alert')).toHaveTextContent('не сохранено');
});
