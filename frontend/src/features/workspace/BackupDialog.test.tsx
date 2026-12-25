import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { failure, renderPage } from '../../test/renderPage';
import BackupDialog from './BackupDialog';

it('saves the archive to a file and warns about secrets', async () => {
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:archive');
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const user = userEvent.setup();
  renderPage(<BackupDialog onClose={() => {}} />, { 'GET /backup': () => 'archive' });
  await user.click(screen.getByRole('checkbox', { name: 'Включить значения секретов' }));
  expect(screen.getByRole('alert')).toHaveTextContent('без шифрования');
  await user.click(screen.getByRole('button', { name: 'Сохранить копию' }));
  await waitFor(() => expect(click).toHaveBeenCalledOnce());
  expect((click.mock.contexts[0] as HTMLAnchorElement).download).toMatch(/^apiforge-.+\.apiforge$/);
  expect(createObjectURL.mock.calls[0][0].size).toBeGreaterThan(0);
});

/** Files of jsdom cannot be read by the Request of Node, so only the name is sent. */
class NamesOnlyForm extends URLSearchParams {
  append(name: string, value: string | File) {
    super.append(name, typeof value === 'string' ? value : value.name);
  }
}

it('restores projects and explains a wrong file', async () => {
  vi.stubGlobal('FormData', NamesOnlyForm);
  const user = userEvent.setup();
  const onClose = vi.fn();
  const answers = [failure('invalid_backup'), [{ id: 'n', name: 'Магазин 2' }]];
  renderPage(<BackupDialog onClose={onClose} />, { 'POST /backup/restore': () => answers.shift() });
  const input = screen.getByLabelText('Восстановить из файла', { selector: 'input' });
  await user.upload(input, new File(['x'], 'a.zip'));
  expect(await screen.findByRole('alert')).toHaveTextContent('не резервная копия');
  expect(onClose).not.toHaveBeenCalled();
  await user.upload(input, new File(['y'], 'b.zip'));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(screen.getByText('Восстановлено: Магазин 2')).toBeVisible();
});
