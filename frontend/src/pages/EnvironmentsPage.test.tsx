import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { renderPage } from '../test/renderPage';
import EnvironmentsPage from './EnvironmentsPage';

it('keeps an untouched secret when another variable changes', async () => {
  const environment = {
    id: 'e',
    project_id: 'p',
    name: 'Тест',
    variables: [
      { id: 'v1', key: 'base', value: 'http://x', has_value: true, secret: false, enabled: true },
      { id: 'v2', key: 'token', value: null, has_value: true, secret: true, enabled: true },
    ],
  };
  const saved: { variables: unknown[] }[] = [];
  const user = userEvent.setup();
  renderPage(<EnvironmentsPage />, {
    'GET /projects/p/environments': () => [environment],
    'PATCH /environments/e': (body) => {
      saved.push(body as (typeof saved)[number]);
      return environment;
    },
  });
  expect(await screen.findByPlaceholderText('Значение сохранено и скрыто')).toHaveValue('');
  await user.type(screen.getByRole('textbox', { name: 'Значение, строка 1' }), '/v2');
  await user.click(screen.getByRole('button', { name: 'Сохранить' }));
  expect(saved[0].variables).toEqual([
    { id: 'v1', key: 'base', value: 'http://x/v2', secret: false, enabled: true },
    { id: 'v2', key: 'token', value: null, secret: true, enabled: true },
  ]);
});

it('renames a variable in requests before saving the environment', async () => {
  const variable = { has_value: true, secret: false, enabled: true };
  const environment = {
    id: 'e',
    project_id: 'p',
    name: 'Тест',
    variables: [
      { ...variable, id: 'v1', key: 'host', value: 'http://x' },
      { ...variable, id: 'v2', key: 'full', value: '{{host}}/v1' },
    ],
  };
  const calls: unknown[] = [];
  const user = userEvent.setup();
  renderPage(<EnvironmentsPage />, {
    'GET /projects/p/environments': () => [environment],
    'POST /projects/p/variables/rename': (body) => {
      calls.push(body);
      return { environments: 1, requests: 2 };
    },
    'PATCH /environments/e': (body) => {
      calls.push(body);
      return environment;
    },
  });
  const field = await screen.findByRole('textbox', { name: 'Ключ, строка 1' });
  await user.clear(field);
  await user.type(field, 'base');
  expect(screen.getByRole('checkbox', { name: /Переименовать также/ })).toBeChecked();
  await user.click(screen.getByRole('button', { name: 'Сохранить' }));
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls).toMatchObject([
    { old_key: 'host', new_key: 'base' },
    { variables: [{ key: 'base' }, { key: 'full', value: '{{base}}/v1' }] },
  ]);
});
