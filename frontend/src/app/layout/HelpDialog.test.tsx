import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { resetOverlays, setOverlays } from '../../shared/ui/overlays';
import { fakeDesktop } from '../../test/fakeDesktop';
import { renderPage } from '../../test/renderPage';
import HelpDialog from './HelpDialog';

afterEach(() => {
  resetOverlays();
  delete window.desktop;
});

it('shows the version and opens GitHub outside the program', async () => {
  const { desktop } = fakeDesktop();
  const openExternal = vi.spyOn(desktop, 'openExternal');
  const user = userEvent.setup();
  setOverlays({ help: 'about' });
  renderPage(<HelpDialog section="about" />, {});
  const dialog = within(screen.getByRole('dialog', { name: 'О программе' }));
  expect(dialog.getByText('Версия 0.4.0')).toBeVisible();
  await user.click(dialog.getByRole('link', { name: 'Исходный код на GitHub' }));
  expect(openExternal).toHaveBeenCalledWith('https://github.com/Masterofowls/APIForge');
});

it('answers a question and works without the desktop program', async () => {
  const user = userEvent.setup();
  renderPage(<HelpDialog section="faq" />, {});
  await user.click(screen.getByRole('button', { name: 'Нужна ли учётная запись?' }));
  expect(screen.getByText('Нет. Программа работает без регистрации и входа.')).toBeVisible();
});
