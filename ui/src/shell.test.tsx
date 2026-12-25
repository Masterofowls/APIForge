import { fireEvent, render, renderHook, screen } from '@testing-library/react';
import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { Progress, Select, Switch } from './components/controls.tsx';
import { Dialog, Message, Placeholder } from './components/feedback.tsx';
import { AppWindow, Group, Page, Row } from './components/layout.tsx';
import { browserDesktop, desktop } from './desktop.ts';
import { useDesktop } from './useDesktop.ts';

it('reports changes of a list and a switch', () => {
  const onSelect = vi.fn();
  const onToggle = vi.fn();
  const options = [
    { value: 'a', label: 'A' },
    { value: 'b', label: 'B' },
  ];
  render(
    <>
      <Select aria-label="Letter" value="a" options={options} onChange={onSelect} />
      <Switch aria-label="On" checked={false} onChange={onToggle} />
      <Progress label="Busy" />
      <Progress label="Done" value={40} />
    </>,
  );
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'b' } });
  fireEvent.click(screen.getByRole('switch'));
  expect(onSelect).toHaveBeenCalledWith('b');
  expect(onToggle).toHaveBeenCalledWith(true);
  expect(screen.getByRole('progressbar', { name: 'Done' })).toHaveAttribute('value', '40');
});

it('lays out a window and moves between its pages', () => {
  const onNavigate = vi.fn();
  render(
    <AppWindow
      items={[{ id: 'a', label: 'First', icon: <svg />, last: true }]}
      current="a"
      onNavigate={onNavigate}
      navLabel="Pages"
      skipLabel="Skip"
    >
      <Page title="Title">
        <Group title="Group">
          <Row title="Row" detail="Detail" control={(names) => <input {...names} />} />
        </Group>
        <Placeholder action={<span>Do</span>}>Empty</Placeholder>
        <Message kind="bad">Broken</Message>
        <Message>Note</Message>
      </Page>
    </AppWindow>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
  expect(screen.getByRole('main')).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: 'First' }));
  expect(onNavigate).toHaveBeenCalledWith('a');
  expect(screen.getByRole('textbox', { name: 'Row' })).toHaveAccessibleDescription('Detail');
  expect(screen.getByRole('alert')).toHaveTextContent('Broken');
});

it('opens a dialog on its safe button and closes it on Escape', () => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
  const onClose = vi.fn();
  const dialog = (open: boolean) => (
    <Dialog title="Sure?" open={open} onClose={onClose} actions={<button>Cancel</button>}>
      Text
    </Dialog>
  );
  const { rerender } = render(dialog(true));
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
  expect(onClose).toHaveBeenCalled();
  rerender(dialog(false));
  expect(screen.queryByText('Sure?')).not.toBeInTheDocument();
});

it('answers in a browser without the desktop program', async () => {
  const browser = browserDesktop();
  const listener = vi.fn();
  const stop = browser.subscribe(listener);
  await browser.saveSettings({ theme: 'dark', language: 'ru' });
  stop();
  expect(listener).toHaveBeenCalledOnce();
  expect(document.documentElement.dataset.theme).toBe('dark');
  expect(browser.getState().language).toBe('ru');
  expect(browser.fileUrl('a')).toBe('a');
  await expect(browser.connection()).resolves.toBeNull();
  await expect(browser.takeOpened()).resolves.toEqual([]);
  await expect(browser.checkUpdate()).resolves.toBeNull();
  await expect(browser.installUpdate()).rejects.toThrow('desktop program');
  browser.on('x', () => {})();
  browser.onAction(() => {})();
  browser.onFiles(() => {})();
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  await browser.openExternal('https://example.com');
  expect(open).toHaveBeenCalledWith('https://example.com', '_blank', 'noopener');
});

it('gives a component the state', () => {
  const { result } = renderHook(() => useDesktop());
  act(() => void desktop.saveSettings({ theme: 'light' }));
  expect(result.current.settings.theme).toBe('light');
});
