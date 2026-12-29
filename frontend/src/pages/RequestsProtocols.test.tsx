import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { flushSync } from 'react-dom';
import { expect, it } from 'vitest';
import { renderPage, type Backend } from '../test/renderPage';
import RequestsPage from './RequestsPage';

async function openDraft(backend: Backend, url: string) {
  const user = userEvent.setup();
  renderPage(<RequestsPage />, backend);
  await user.type(await screen.findByRole('textbox', { name: 'Адрес' }), url);
  return user;
}

async function pickMethod(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole('combobox', { name: 'Метод' }));
  await user.click(await screen.findByRole('option', { name }));
}

it('connects a WebSocket, shows messages and disconnects', async () => {
  const sent: unknown[] = [];
  const user = await openDraft(
    {
      'POST /streams': (body) => {
        sent.push(body);
        return { id: 's1', can_send: true };
      },
      'GET /streams/s1': () => ({
        events: [{ index: 1, kind: 'received', text: 'hello', time: 0 }],
        closed: true,
      }),
    },
    'ws://x/chat',
  );
  await pickMethod(user, 'WS');
  await user.click(screen.getByRole('button', { name: 'Подключиться' }));
  const panel = await screen.findByRole('region', { name: 'Соединение' });
  expect(await within(panel).findByText('hello')).toBeVisible();
  expect(within(panel).getByRole('status')).toHaveTextContent('Соединение закрыто.');
  expect(sent).toMatchObject([{ spec: { protocol: 'websocket', method: 'WS' } }]);
});

it('stays disconnected after the button is pressed', async () => {
  let opened = 0;
  const user = await openDraft(
    {
      'POST /streams': () => ({ id: `s${(opened += 1)}`, can_send: true }),
      'GET /streams/s1': () => new Promise(() => {}),
    },
    'ws://x/chat',
  );
  await pickMethod(user, 'WS');
  await user.click(screen.getByRole('button', { name: 'Подключиться' }));
  const stop = await screen.findByRole('button', { name: 'Отключиться' });
  // A browser draws the change before it runs the default action of the click.
  const draw = () => flushSync(() => {});
  document.addEventListener('click', draw);
  await user.click(stop);
  document.removeEventListener('click', draw);
  expect(await screen.findByRole('button', { name: 'Подключиться' })).toBeVisible();
  expect(opened).toBe(1);
});

it('loads gRPC methods and fills the example message', async () => {
  const sent: unknown[] = [];
  const user = await openDraft(
    {
      'POST /grpc/methods': () => [
        {
          name: 'demo.Echo/Say',
          client_streaming: false,
          server_streaming: false,
          example: '{"name": ""}',
        },
      ],
      'POST /execute': (body) => {
        sent.push(body);
        return { error: { code: 'connect_failed', message: '' }, assertions: [] };
      },
    },
    'localhost:50051',
  );
  await pickMethod(user, 'GRPC');
  await user.click(screen.getByRole('tab', { name: 'gRPC' }));
  await user.click(screen.getByRole('button', { name: 'Загрузить методы' }));
  expect(await screen.findByRole('combobox', { name: 'Метод сервиса' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Отправить' }));
  await waitFor(() =>
    expect(sent).toMatchObject([
      { spec: { grpc: { method: 'demo.Echo/Say' }, body: { text: '{"name": ""}' } } },
    ]),
  );
});

it('edits variables from the response and scripts', async () => {
  const user = await openDraft({}, 'http://x');
  await user.click(screen.getByRole('tab', { name: 'Из ответа' }));
  await user.click(screen.getByRole('button', { name: 'Добавить переменную' }));
  await user.type(screen.getByRole('textbox', { name: 'Имя переменной' }), 'token');
  expect(screen.getByText(/Окружение не выбрано/)).toBeVisible();
  expect(screen.getByRole('tab', { name: 'Из ответа (1)' })).toBeVisible();
  await user.click(screen.getByRole('tab', { name: 'Авторизация' }));
  await user.click(screen.getByRole('combobox', { name: 'Способ авторизации' }));
  await user.click(await screen.findByRole('option', { name: 'OAuth 2.0' }));
  expect(screen.getByRole('button', { name: 'Получить токен' })).toBeDisabled();
});
