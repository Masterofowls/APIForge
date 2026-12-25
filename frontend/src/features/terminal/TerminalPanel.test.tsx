import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Terminal, TerminalMessage } from '../../shared/desktop/bridge';
import { renderPage } from '../../test/renderPage';
import TerminalPanel from './TerminalPanel';

// jsdom cannot draw the terminal itself.
const written: string[] = [];
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    cols = 80;
    rows = 24;
    options = {};
    write = (text: string) => written.push(text);
    loadAddon() {}
    open() {}
    focus() {}
    dispose() {}
    onData() {}
    onResize() {}
    attachCustomKeyEventHandler() {}
  },
}));
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit() {}
  },
}));

beforeEach(() => {
  written.length = 0;
});

function fakeTerminal(open: Terminal['open']) {
  let send: (message: TerminalMessage) => void = () => {};
  const terminal = {
    open: vi.fn(open),
    write: vi.fn(async () => {}),
    resize: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    listen: (handler: typeof send) => {
      send = handler;
      return () => {};
    },
  };
  return { terminal, send: (message: TerminalMessage) => send(message) };
}

it('shows the output of its own shell and closes it on restart', async () => {
  const user = userEvent.setup();
  let next = 0;
  const { terminal, send } = fakeTerminal(async () => ++next);
  renderPage(<TerminalPanel terminal={terminal} open />, {});
  await waitFor(() => expect(terminal.open).toHaveBeenCalledWith(80, 24));
  act(() => {
    send({ id: 1, data: 'готово' });
    send({ id: 9, data: 'чужое' });
    send({ id: 1, exit: true });
  });
  expect(written).toEqual(['готово', '\r\nПроцесс завершён\r\n']);
  await user.click(screen.getByRole('button', { name: 'Перезапустить' }));
  expect(terminal.close).toHaveBeenCalledWith(1);
  await waitFor(() => expect(terminal.open).toHaveBeenCalledTimes(2));
});

it('says that the shell did not start', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { terminal } = fakeTerminal(async () => {
    throw new Error('no shell');
  });
  renderPage(<TerminalPanel terminal={terminal} open />, {});
  await waitFor(() => expect(written).toEqual(['Не удалось запустить оболочку']));
});
