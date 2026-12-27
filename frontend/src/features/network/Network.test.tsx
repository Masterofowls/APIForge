import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { renderPage } from '../../test/renderPage';
import ConnectionCheck from './ConnectionCheck';
import NetworkSettingsForm from './NetworkSettingsForm';

it('saves a proxy and drops an empty certificate row', async () => {
  const saved: unknown[] = [];
  const stored = {
    proxy_mode: 'system',
    proxy_url: '',
    no_proxy: '',
    ca_file: '',
    client_certificates: [],
  };
  renderPage(<NetworkSettingsForm />, {
    'GET /network/settings': () => stored,
    'PUT /network/settings': (body) => {
      saved.push(body);
      return body;
    },
  });
  const user = userEvent.setup();
  await user.click(await screen.findByRole('combobox'));
  await user.click(screen.getByRole('option', { name: /Свой/ }));
  await user.type(screen.getByRole('textbox', { name: /Адрес прокси/ }), 'http://proxy:3128');
  await user.click(screen.getByRole('button', { name: /сертификат/i }));
  await user.click(screen.getByRole('button', { name: 'Сохранить' }));
  await waitFor(() =>
    expect(saved).toMatchObject([
      { proxy_mode: 'custom', proxy_url: 'http://proxy:3128', client_certificates: [] },
    ]),
  );
});

it('shows every step of the connection check', async () => {
  renderPage(<ConnectionCheck projectId="p" environmentId={null} url="https://x.dev" />, {
    'POST /network/check': () => [
      { name: 'dns', ok: true, detail: '10.0.0.1', duration_ms: 3 },
      { name: 'tcp', ok: false, detail: 'refused', duration_ms: 0 },
    ],
  });
  await userEvent.click(screen.getByRole('button'));
  expect(await screen.findByText(/10\.0\.0\.1/)).toBeVisible();
  expect(screen.getByText(/refused/)).toBeVisible();
});
