import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { renderPage } from '../../test/renderPage';
import CookieList from './CookieList';

it('lists the cookies of the open project and deletes them', async () => {
  let cookies = [{ name: 'session', value: 'abc', domain: 'x.dev', path: '/' }];
  renderPage(<CookieList />, {
    'GET /projects/p/cookies': () => cookies,
    'DELETE /projects/p/cookies': () => {
      cookies = [];
      return null;
    },
  });
  expect(await screen.findByText('session=abc')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: /Удалить все/i }));
  await waitFor(() => expect(screen.queryByText('session=abc')).toBeNull());
});
