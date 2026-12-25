import { fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { renderPage } from '../../test/renderPage';
import FileDrop from './FileDrop';

const imported = {
  collection_id: 'c',
  collection_name: 'Заказы',
  requests: 2,
  environment_id: null,
  environment_name: null,
  warnings: [],
};
const file = (name: string, text = '{}') =>
  Object.assign(new File([text], name), { text: () => Promise.resolve(text) });
const drag = (files: File[]) => ({ dataTransfer: { types: ['Files'], files, dropEffect: 'none' } });

it('imports dropped files and names the ones that do not fit', async () => {
  const sent: unknown[] = [];
  renderPage(<FileDrop />, {
    'POST /projects/p/import': (body) => {
      sent.push(body);
      return imported;
    },
  });
  fireEvent.dragEnter(document.body, drag([]));
  expect(screen.getByText('Отпустите файл, чтобы импортировать его')).toBeVisible();
  fireEvent.drop(document.body, drag([file('orders.json', '{"info":1}'), file('cat.png')]));
  expect(await screen.findByRole('alert')).toHaveTextContent('Коллекция «Заказы» импортирована');
  expect(screen.getByRole('alert')).toHaveTextContent('cat.png: такой файл не поддерживается');
  expect(sent).toEqual([{ content: '{"info":1}' }]);
  expect(screen.queryByText('Отпустите файл, чтобы импортировать его')).not.toBeInTheDocument();
});

it('leaves dragged text alone and ignores files while a dialog is open', () => {
  const handler = vi.fn(() => imported);
  renderPage(
    <div role="dialog">
      <FileDrop />
    </div>,
    { 'POST /projects/p/import': handler },
  );
  const text = { dataTransfer: { types: ['text/plain'], files: [] } };
  expect(fireEvent.dragOver(document.body, text)).toBe(true);
  expect(fireEvent.drop(document.body, drag([file('orders.json')]))).toBe(false);
  expect(handler).not.toHaveBeenCalled();
});
