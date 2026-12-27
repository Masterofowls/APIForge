import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { emptySpec } from '../features/requests/spec';
import { failure, renderPage, type Backend } from '../test/renderPage';
import RequestsPage from './RequestsPage';

const answer = {
  method: 'GET',
  url: 'http://x/orders',
  status_code: 200,
  reason: 'OK',
  headers: [['Content-Type', 'application/json']],
  body: '',
  body_encoding: 'text',
  truncated: null,
  size: 0,
  duration_ms: 42,
  error: null,
  assertions: [],
};

async function openDraft(backend: Backend) {
  const user = userEvent.setup();
  renderPage(<RequestsPage />, backend);
  // The first visit starts with an empty request.
  await user.type(await screen.findByRole('textbox', { name: 'Адрес' }), 'http://x/orders');
  return user;
}

it('sends the draft and shows the answer', async () => {
  const sent: unknown[] = [];
  const user = await openDraft({
    'POST /execute': (body) => {
      sent.push(body);
      return answer;
    },
  });
  await user.type(screen.getByRole('textbox', { name: 'Ключ, строка 1' }), 'q');
  await user.click(screen.getByRole('button', { name: 'Отправить' }));
  const response = await screen.findByRole('region', { name: 'Ответ' });
  expect(await within(response).findByText('200')).toBeVisible();
  expect(within(response).getByText('Сервер вернул пустое тело.')).toBeVisible();
  expect(sent).toMatchObject([
    { project_id: 'p', spec: { url: 'http://x/orders', params: [{ key: 'q', value: '' }] } },
  ]);
});

it('explains a network failure', async () => {
  const error = { code: 'connect_failed', message: 'refused' };
  const user = await openDraft({ 'POST /execute': () => ({ ...answer, status_code: 0, error }) });
  await user.keyboard('{Control>}{Enter}{/Control}');
  expect(await screen.findByText(/Не удалось подключиться к серверу/)).toBeVisible();
});

it('warns about unknown variables and unsaved tabs', async () => {
  const user = await openDraft({});
  await user.type(screen.getByRole('textbox', { name: 'Адрес' }), '/{{{{id}}');
  expect(screen.getByText('Нет в выбранном окружении: id')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Закрыть вкладку «Новый запрос»' }));
  const dialog = await screen.findByRole('dialog');
  await user.click(within(dialog).getByRole('button', { name: 'Не сохранять' }));
  await waitFor(() => expect(screen.getByText('Нет открытых запросов')).toBeVisible());
});

const orders = {
  id: 'c',
  project_id: 'p',
  name: 'Заказы',
  auth: null,
  color: null,
  icon: null,
  requests: [
    { id: 'r1', name: 'Список', method: 'GET' },
    { id: 'r2', name: 'Создать', method: 'POST' },
  ],
};

it('saves a draft into a new collection', async () => {
  const created: unknown[] = [];
  const user = await openDraft({
    'POST /collections': (body) => {
      created.push(body);
      return { ...orders, id: 'new', requests: [] };
    },
    'POST /requests': (body) => {
      created.push(body);
      return { id: 'r9', method: 'GET', ...(body as object) };
    },
  });
  await user.keyboard('{Control>}s{/Control}');
  const dialog = await screen.findByRole('dialog');
  await user.type(within(dialog).getByRole('textbox', { name: 'Название' }), 'Все заказы');
  await user.type(
    within(dialog).getByRole('textbox', { name: 'Название новой коллекции' }),
    'Заказы',
  );
  await user.click(within(dialog).getByRole('button', { name: 'Сохранить' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(created).toMatchObject([
    { project_id: 'p', name: 'Заказы' },
    { collection_id: 'new', name: 'Все заказы', spec: { url: 'http://x/orders' } },
  ]);
  expect(screen.getByRole('button', { name: 'Закрыть вкладку «Все заказы»' })).toBeVisible();
});

it('sends the chosen authorization and checks', async () => {
  const sent: unknown[] = [];
  const user = await openDraft({
    'POST /execute': (body) => {
      sent.push(body);
      return answer;
    },
  });
  await user.click(screen.getByRole('tab', { name: 'Авторизация' }));
  await user.click(screen.getByRole('combobox', { name: 'Способ авторизации' }));
  await user.click(screen.getByRole('option', { name: /Bearer/ }));
  await user.type(screen.getByRole('textbox', { name: 'Токен' }), 'abc');
  await user.click(screen.getByRole('tab', { name: 'Проверки' }));
  await user.click(screen.getByRole('button', { name: 'Добавить проверку' }));
  await user.click(screen.getByRole('button', { name: 'Отправить' }));
  await screen.findByText('200');
  expect(sent).toMatchObject([
    { spec: { auth: { type: 'bearer', token: 'abc' }, assertions: [{ type: 'status' }] } },
  ]);
});

it('reorders requests and runs the collection', async () => {
  const calls: unknown[] = [];
  const user = userEvent.setup();
  renderPage(<RequestsPage />, {
    'GET /projects/p/collections': () => [orders],
    'PATCH /requests/r1': (body) => {
      calls.push(body);
      return { ...orders.requests[0], collection_id: 'c' };
    },
    'POST /collections/c/runs': () => ({ id: 'run1' }),
  });
  // jsdom has no wide screen, so the collections are in the drawer.
  await user.click(screen.getByRole('button', { name: 'Коллекции' }));
  await user.click(await screen.findByRole('button', { name: 'Действия: Список' }));
  await user.click(screen.getByRole('menuitem', { name: 'Переместить ниже' }));
  await waitFor(() => expect(calls).toEqual([{ collection_id: 'c', position: 1, folder: '' }]));
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  await user.click(screen.getByRole('button', { name: 'Действия: Заказы' }));
  await user.click(screen.getByRole('menuitem', { name: 'Запустить все запросы' }));
  expect(await screen.findByText('path: /runs/run1')).toBeVisible();
});

it('imports several files and names the broken one', async () => {
  const user = userEvent.setup();
  renderPage(<RequestsPage />, {
    'POST /projects/p/import': (body) => {
      const { content } = body as { content: string };
      if (content.startsWith('<')) {
        return failure('unsupported_import');
      }
      return content.includes('values')
        ? { collection_name: null, requests: 0, environment_name: 'Stage', warnings: [] }
        : { collection_name: 'Shop', requests: 2, environment_name: null, warnings: [] };
    },
  });
  await user.click(screen.getByRole('button', { name: 'Коллекции' }));
  await user.click(await screen.findByRole('button', { name: 'Импорт' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Импорт' }));
  await user.upload(dialog.getByLabelText('Выбрать файлы'), [
    new File(['{"info":{},"item":[]}'], 'shop.json'),
    new File(['{"values":[]}'], 'stage.json'),
    new File(['<html>'], 'page.json'),
  ]);
  const notice = await screen.findByRole('alert');
  expect(notice).toHaveTextContent('Коллекция «Shop» импортирована');
  expect(notice).toHaveTextContent('Окружение «Stage» импортировано');
  expect(notice).toHaveTextContent('page.json: Формат не распознан');
});

const preview = {
  method: 'GET',
  url: 'http://x/orders',
  headers: [['Authorization', 'Bearer ***']],
  body: null,
  file: null,
  parts: null,
  truncated: false,
  missing_variables: [],
  cyclic_variables: [],
  has_secrets: true,
  code: { curl: 'curl http://x/orders', powershell: '', python: 'import httpx', javascript: '' },
};

it('shows what will be sent and reveals secrets on demand', async () => {
  const asked: unknown[] = [];
  const user = await openDraft({
    'POST /preview': (body) => {
      asked.push((body as { show_secrets: boolean }).show_secrets);
      return preview;
    },
  });
  await user.click(screen.getByRole('button', { name: 'Предпросмотр запроса' }));
  const dialog = within(await screen.findByRole('dialog'));
  expect(await dialog.findByText(/Authorization: Bearer \*\*\*/)).toBeVisible();
  await user.click(dialog.getByRole('tab', { name: 'Python' }));
  expect(await dialog.findByText('import httpx')).toBeVisible();
  await user.click(dialog.getByRole('switch', { name: 'Показать секреты' }));
  await waitFor(() => expect(asked).toEqual([false, true]));
});

it('reads a pasted cURL command into the empty request', async () => {
  const user = userEvent.setup();
  renderPage(<RequestsPage />, {
    'POST /curl/parse': () => ({
      spec: { ...emptySpec(), method: 'PUT', url: 'http://x/a' },
      files_skipped: 1,
    }),
  });
  await user.click(await screen.findByRole('textbox', { name: 'Адрес' }));
  await user.paste('curl -X PUT http://x/a -T file');
  await waitFor(() =>
    expect(screen.getByRole('textbox', { name: 'Адрес' })).toHaveValue('http://x/a'),
  );
  expect(screen.getAllByRole('button', { name: /^Закрыть вкладку/ })).toHaveLength(1);
  expect(screen.getByRole('alert')).toHaveTextContent('Выберите заново 1 файл');
});

const environment = {
  id: 'e',
  project_id: 'p',
  name: 'Тест',
  variables: [
    { id: 'v', key: 'base_url', value: 'http://x', has_value: true, secret: false, enabled: true },
  ],
};

it('creates a missing variable without sending the request', async () => {
  const calls: unknown[] = [];
  const user = await openDraft({
    'GET /projects/p/environments': () => [environment],
    'PATCH /environments/e': (body) => {
      calls.push(body);
      return environment;
    },
    'POST /execute': () => {
      calls.push('sent');
      return answer;
    },
  });
  await user.type(screen.getByRole('textbox', { name: 'Адрес' }), '/{{{{id}}');
  await user.click(screen.getByRole('button', { name: 'Создать id' }));
  const dialog = within(await screen.findByRole('dialog'));
  await user.type(dialog.getByLabelText('Значение'), '7');
  await user.click(dialog.getByRole('button', { name: 'Создать' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(calls).toMatchObject([
    {
      variables: [
        { id: 'v', key: 'base_url' },
        { key: 'id', value: '7', enabled: true },
      ],
    },
  ]);
  // The changed environment is selected, so its variables are offered now.
  const url = screen.getByRole('textbox', { name: 'Адрес' });
  await user.clear(url);
  await user.type(url, '{{{{ba');
  await user.click(await screen.findByRole('option', { name: /base_url/ }));
  expect(url).toHaveValue('{{base_url}}');
});

it('offers header names and shows path variables', async () => {
  const user = await openDraft({});
  await user.type(screen.getByRole('textbox', { name: 'Адрес' }), '/:id');
  await user.type(screen.getByRole('textbox', { name: 'Значение id в пути' }), '7');
  await user.click(screen.getByRole('tab', { name: 'Заголовки' }));
  await user.type(screen.getByRole('textbox', { name: 'Ключ, строка 1' }), 'content-t');
  await user.keyboard('{ArrowDown}{Enter}');
  expect(screen.getByRole('textbox', { name: 'Ключ, строка 1' })).toHaveValue('Content-Type');
  await user.click(screen.getByRole('tab', { name: 'Параметры (1)' }));
  expect(screen.getByRole('textbox', { name: 'Значение id в пути' })).toHaveValue('7');
});

it('closes the other tabs from the context menu after a confirmation', async () => {
  const user = await openDraft({});
  await user.click(screen.getByRole('button', { name: 'Новый запрос', description: '' }));
  const current = screen.getAllByTitle('Новый запрос')[1];
  await user.pointer({ keys: '[MouseRight]', target: current });
  await user.click(await screen.findByRole('menuitem', { name: 'Закрыть остальные' }));
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent('Изменения в запросе «Новый запрос» пропадут.');
  await user.click(within(dialog).getByRole('button', { name: 'Не сохранять' }));
  await waitFor(() =>
    expect(screen.getAllByRole('button', { name: /^Закрыть вкладку/ })).toHaveLength(1),
  );
  expect(screen.getByRole('textbox', { name: 'Адрес' })).toHaveValue('');
});

it('sets the authorization of a collection', async () => {
  const saved: unknown[] = [];
  const user = userEvent.setup();
  renderPage(<RequestsPage />, {
    'GET /projects/p/collections': () => [orders],
    'PATCH /collections/c': (body) => {
      saved.push(body);
      return orders;
    },
  });
  await user.click(screen.getByRole('button', { name: 'Коллекции' }));
  await user.pointer({
    keys: '[MouseRight]',
    target: await screen.findByRole('button', { name: 'Заказы' }),
  });
  await user.click(await screen.findByRole('menuitem', { name: 'Авторизация коллекции' }));
  const dialog = within(await screen.findByRole('dialog', { name: /Авторизация коллекции/ }));
  await user.click(dialog.getByRole('combobox', { name: 'Способ авторизации' }));
  await user.click(screen.getByRole('option', { name: /Bearer/ }));
  await user.type(dialog.getByRole('textbox', { name: 'Токен' }), 'abc');
  await user.click(dialog.getByRole('button', { name: 'Сохранить' }));
  await waitFor(() => expect(saved).toMatchObject([{ auth: { type: 'bearer', token: 'abc' } }]));
});

it('compares an answer with the previous one and filters JSON', async () => {
  let count = 0;
  const user = await openDraft({
    'POST /execute': () => {
      count += 1;
      return { ...answer, body: '{"id": 1}', history_id: `h${count}` };
    },
    'POST /response/filter': () => ({ result: null }),
  });
  await user.click(screen.getByRole('button', { name: 'Отправить' }));
  await user.click(await screen.findByRole('button', { name: 'Фильтр JSONPath' }));
  await user.type(screen.getByRole('textbox', { name: 'Фильтр JSONPath' }), '$.nope{Enter}');
  expect(await screen.findByText('По этому пути ничего не найдено')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Сравнить с предыдущим' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Отправить' }));
  await user.click(await screen.findByRole('button', { name: 'Сравнить с предыдущим' }));
  expect(await screen.findByText('path: /history/compare?left=h1&right=h2')).toBeVisible();
});

it('imports an OpenAPI description by its link', async () => {
  const sent: unknown[] = [];
  const user = userEvent.setup();
  renderPage(<RequestsPage />, {
    'POST /projects/p/import/preview': () => ({
      kind: 'collection',
      name: 'Shop',
      requests: [{ name: 'Orders', method: 'GET', url: '{{base_url}}/orders' }],
      variables: 1,
      warnings: [],
    }),
    'POST /projects/p/import': (body) => {
      sent.push(body);
      const warnings = [{ code: 'cookies_skipped', count: 2 }];
      const names = { collection_name: 'Shop', environment_name: 'Shop', environment_id: 'e' };
      return { ...names, requests: 5, warnings };
    },
    'GET /projects/p/environments': () => [environment],
  });
  await user.click(screen.getByRole('button', { name: 'Коллекции' }));
  await user.click(await screen.findByRole('button', { name: 'Импорт' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Импорт' }));
  await user.type(dialog.getByLabelText('Команда, ссылка или текст'), 'https://x.dev/openapi.json');
  await user.click(dialog.getByRole('button', { name: 'Далее' }));
  expect(await dialog.findByText('Orders')).toBeVisible();
  expect(sent).toEqual([]);
  await user.click(dialog.getByRole('button', { name: 'Импорт' }));
  expect(await screen.findByText(/параметры cookie не поддерживаются: 2/)).toBeVisible();
  expect(sent).toEqual([{ url: 'https://x.dev/openapi.json' }]);
  await user.type(await screen.findByRole('textbox', { name: 'Адрес' }), '{{{{base_url}}');
  expect(screen.queryByText(/Нет в выбранном окружении/)).not.toBeInTheDocument();
});

it('sends a GET with a new body as POST', async () => {
  const user = await openDraft({});
  await user.click(screen.getByRole('tab', { name: 'Тело' }));
  await user.click(screen.getByRole('combobox', { name: 'Тип тела' }));
  await user.click(screen.getByRole('option', { name: 'YAML' }));
  expect(screen.getByRole('combobox', { name: 'Метод' })).toHaveTextContent('POST');
});

it('previews one chosen file and goes back without importing', async () => {
  const user = userEvent.setup();
  renderPage(<RequestsPage />, {
    'POST /projects/p/import/preview': () => ({
      kind: 'environment',
      name: 'Stage',
      requests: [],
      variables: 3,
      warnings: [],
    }),
  });
  await user.click(screen.getByRole('button', { name: 'Коллекции' }));
  await user.click(await screen.findByRole('button', { name: 'Импорт' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Импорт' }));
  await user.upload(
    dialog.getByLabelText('Выбрать файлы'),
    new File(['{"values":[]}'], 'stage.json'),
  );
  expect(await dialog.findByText('Окружение. Переменных: 3')).toBeVisible();
  await user.click(dialog.getByRole('button', { name: 'Назад' }));
  expect(dialog.getByLabelText('Команда, ссылка или текст')).toBeVisible();
});
