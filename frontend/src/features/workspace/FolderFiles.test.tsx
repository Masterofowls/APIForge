import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { failure, renderPage } from '../../test/renderPage';
import FolderFiles from './FolderFiles';

it('exports the project to the folder and shows why an import failed', async () => {
  const user = userEvent.setup();
  renderPage(<FolderFiles />, {
    'POST /folder/export': () => ({ written: 3, removed: 0, attachments: 0 }),
    'POST /folder/import': () => failure('no_folder_project'),
  });
  const exportButton = screen.getByRole('button', { name: 'Выгрузить в папку' });
  expect(exportButton).toBeDisabled();
  await user.type(screen.getByRole('textbox', { name: 'Путь к папке' }), 'C:/repo');
  await user.click(exportButton);
  expect(await screen.findByText('Записано файлов: 3.')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Загрузить из папки' }));
  expect(await screen.findByText(/apiforge\/project\.yaml/)).toBeVisible();
});
