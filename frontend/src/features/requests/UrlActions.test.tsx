import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { renderPage, type Backend } from '../../test/renderPage';
import CodesCatalog from '../../app/layout/CodesCatalog';
import UrlActions from './UrlActions';
import type { RequestTab } from './workspaceSlice';

const tab = {
  id: 't',
  projectId: 'p',
  requestId: null,
  collectionId: null,
  name: 'Заказы',
  draft: { url: 'http://a.test/' },
} as unknown as RequestTab;

it('sends the request to every address and shows each outcome', async () => {
  const sent: string[] = [];
  const backend: Backend = {
    'POST /execute': (body) => {
      const { url } = (body as { spec: { url: string } }).spec;
      sent.push(url);
      return url.includes('bad')
        ? { error: { code: 'timeout', message: '' } }
        : { error: null, status_code: 201, duration_ms: 12, size: 5 };
    },
  };
  renderPage(<UrlActions tab={tab} />, backend);
  const user = userEvent.setup();

  await user.click(screen.getByRole('button', { name: 'Действия с адресом' }));
  await user.click(screen.getByRole('menuitem', { name: 'Отправить на несколько адресов' }));
  const field = screen.getByRole('textbox', { name: 'Адреса' });
  await user.clear(field);
  await user.type(field, 'http://one.test/{Enter}{Enter}http://bad.test/');
  await user.click(screen.getByRole('button', { name: 'Отправить' }));

  expect(await screen.findByText('201')).toBeVisible();
  expect(await screen.findByText(/не ответил вовремя/)).toBeVisible();
  expect(sent.sort()).toEqual(['http://bad.test/', 'http://one.test/']);
});

it('copies the address with secrets hidden', async () => {
  const user = userEvent.setup();
  renderPage(<UrlActions tab={tab} />, {
    'POST /preview': () => ({ url: 'http://a.test/?key=••••••' }),
  });

  await user.click(screen.getByRole('button', { name: 'Копировать URL' }));

  expect(await screen.findByText(/секрет/i)).toBeVisible();
  expect(await navigator.clipboard.readText()).toBe('http://a.test/?key=••••••');
});

it('finds a status code in the catalog', async () => {
  renderPage(<CodesCatalog />, {});
  await userEvent.setup().type(screen.getByRole('searchbox'), '201');

  expect(screen.getByText(/Created/)).toBeVisible();
  expect(screen.queryByText(/Not Found/)).not.toBeInTheDocument();
});
