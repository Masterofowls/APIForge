import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildSchema, introspectionFromSchema } from 'graphql';
import { expect, it, vi } from 'vitest';
import { renderPage } from '../../test/renderPage';
import { emptySpec } from '../requests/spec';
import GraphqlEditor from './GraphqlEditor';

const schema = JSON.stringify({
  data: introspectionFromSchema(buildSchema('type Query { a: Int }')),
});

function open(url: string, answer: object) {
  const sent: { save_history?: boolean; spec: { method: string } }[] = [];
  const tab = {
    id: 't',
    projectId: 'p',
    requestId: null,
    collectionId: null,
    name: '',
    saved: null,
    draft: { ...emptySpec(), url },
  };
  renderPage(<GraphqlEditor tab={tab} onChange={vi.fn()} />, {
    'POST /execute': (body) => {
      sent.push(body as (typeof sent)[number]);
      return answer;
    },
  });
  return sent;
}

it('loads the schema without a trace in the history', async () => {
  const sent = open('http://x/graphql', { error: null, body: schema });
  await userEvent.click(screen.getByRole('button', { name: 'Загрузить схему' }));
  expect(await screen.findByText(/Схема загружена/)).toBeVisible();
  expect(sent).toMatchObject([{ save_history: false, spec: { method: 'POST' } }]);
});

it('explains that the server keeps its schema closed', async () => {
  open('http://y/graphql', { error: null, body: '{"errors": []}' });
  await userEvent.click(screen.getByRole('button', { name: 'Загрузить схему' }));
  expect(await screen.findByText(/Сервер не отдал схему/)).toBeVisible();
});
