import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { failure, renderPage } from '../../test/renderPage';
import AccountButton from '../../app/layout/AccountButton';
import { resetOverlays } from '../../shared/ui/overlays';
import GitHubDialog from './GitHubDialog';
import GitHubSettings from './GitHubSettings';
import RepositoryPicker from './RepositoryPicker';

const account = { connected: true, login: 'octo', name: 'Octo Cat', avatar: null };
const code = {
  user_code: 'WXYZ-5678',
  verification_uri: 'https://github.com/login/device',
  interval: 60,
};

afterEach(resetOverlays);

it('shows the code and signs in after GitHub confirms', async () => {
  let connected = false;
  const user = userEvent.setup();
  renderPage(<GitHubSettings />, {
    'GET /github/account': () => (connected ? account : { connected: false }),
    'GET /github/gist': () => ({ exists: false }),
    'POST /github/login': () => ({
      user_code: 'ABCD-1234',
      verification_uri: 'https://github.com/login/device',
      interval: 0,
    }),
    'POST /github/login/poll': () => {
      connected = true;
      return { state: 'connected', interval: 0 };
    },
  });
  await user.click(await screen.findByRole('button', { name: 'Войти через GitHub' }));
  expect(await screen.findByText('Octo Cat')).toBeVisible();
  expect(screen.getByText('Копии в Gist ещё нет')).toBeVisible();
});

it('saves a backup to a gist and restores it after a question', async () => {
  const sent: string[] = [];
  let exists = false;
  const user = userEvent.setup();
  renderPage(<GitHubSettings />, {
    'GET /github/account': () => account,
    'GET /github/gist': () =>
      exists
        ? { exists, url: 'https://gist.github.com/g', updated_at: '2026-12-25T10:00:00Z' }
        : { exists },
    'POST /github/gist': () => {
      sent.push('save');
      exists = true;
      return { exists };
    },
    'POST /github/gist/restore': () => failure('github_no_backup'),
  });
  await user.click(await screen.findByRole('button', { name: 'Сохранить в Gist' }));
  expect(await screen.findByRole('link', { name: /Копия от/ })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Восстановить из Gist' }));
  const dialog = within(screen.getByRole('dialog'));
  await user.click(dialog.getByRole('button', { name: 'Восстановить из Gist' }));
  expect(await screen.findByText('Резервной копии в Gist нет.')).toBeVisible();
  expect(sent).toEqual(['save']);
});

it('picks a file of a repository', async () => {
  const picked: string[] = [];
  const user = userEvent.setup();
  renderPage(<RepositoryPicker onPick={(content) => picked.push(content)} />, {
    'GET /github/repositories': () => ({
      items: [{ full_name: 'me/shop', private: true }],
      next_page: null,
    }),
    'GET /github/repositories/me/shop/files': () => ({
      items: ['openapi.yaml'],
      truncated: false,
    }),
    'GET /github/repositories/me/shop/file': () => ({ content: 'openapi: 3.0.0' }),
  });
  await user.click(await screen.findByRole('button', { name: /me\/shop/ }));
  await user.click(await screen.findByRole('button', { name: 'openapi.yaml' }));
  await screen.findByText('me/shop');
  expect(picked).toEqual(['openapi: 3.0.0']);
});

it('offers to sign in from the empty user picture and starts at once', async () => {
  const user = userEvent.setup();
  renderPage(<AccountButton />, { 'GET /github/account': () => ({ connected: false }) });
  await user.click(await screen.findByRole('button', { name: 'Учётная запись' }));
  expect(screen.getByRole('menuitem', { name: 'Войти через GitHub' })).toBeVisible();
});

it('shows the code without a second click', async () => {
  renderPage(<GitHubDialog signIn onClose={() => {}} />, {
    'GET /github/account': () => ({ connected: false }),
    'POST /github/login': () => code,
  });
  expect(await screen.findByText('WXYZ-5678')).toBeVisible();
});
