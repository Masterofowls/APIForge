import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { renderPage } from '../../test/renderPage';
import AppearanceDialog from './AppearanceDialog';

it('sets a color and clears the icon', async () => {
  const saved: unknown[] = [];
  const onClose = vi.fn();
  const user = userEvent.setup();
  const collection = {
    id: 'c',
    project_id: 'p',
    name: 'Заказы',
    auth: null,
    color: null,
    icon: 'cart' as const,
    folders: null,
    requests: [],
  };
  renderPage(<AppearanceDialog collection={collection} onClose={onClose} />, {
    'PATCH /collections/c': (body) => {
      saved.push(body);
      return collection;
    },
  });
  await user.click(screen.getByRole('button', { name: 'Синий' }));
  await user.click(screen.getByRole('button', { name: 'Корзина' }));
  await user.click(screen.getByRole('button', { name: 'Сохранить' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(saved).toEqual([{ color: 'blue', icon: null }]);
});
