import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { resetOverlays, setOverlays } from '../../shared/ui/overlays';
import { failure, renderPage } from '../../test/renderPage';
import AssistantButton from './AssistantButton';
import AssistantDialog from './AssistantDialog';

const open = (backend: Parameters<typeof renderPage>[1]) => {
  resetOverlays();
  setOverlays({ assistant: true });
  renderPage(<AssistantDialog />, backend);
  return userEvent.setup();
};
const signedIn = () => ({ connected: true, own: null, free: true, used: 9, limit: 10 });

it('sends a question and shows the answer', async () => {
  const user = open({
    'GET /assistant/status': signedIn,
    'POST /assistant/messages': () => ({ reply: 'Нажмите Ctrl+Enter.' }),
  });
  await user.type(await screen.findByRole('textbox'), 'Как отправить?{Enter}');

  expect(await screen.findByText('Нажмите Ctrl+Enter.')).toBeVisible();
  expect(screen.getByText('Осталось бесплатных сообщений: 1 из 10')).toBeVisible();
});

it('keeps the question when it was not sent', async () => {
  const user = open({
    'GET /assistant/status': signedIn,
    'POST /assistant/messages': () => failure('assistant_busy'),
  });
  await user.type(await screen.findByRole('textbox'), 'Вопрос{Enter}');

  expect(await screen.findByText(/Исчерпан лимит провайдера/)).toBeVisible();
  expect(screen.getByRole('textbox')).toHaveValue('Вопрос');
});

it('asks to sign in', async () => {
  open({ 'GET /assistant/status': () => ({ ...signedIn(), connected: false }) });

  expect(await screen.findByText(/после входа через GitHub/)).toBeVisible();
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
});

it('asks for a key when there are no free messages', async () => {
  const user = open({ 'GET /assistant/status': () => ({ ...signedIn(), free: false }) });

  expect(await screen.findByText(/Добавьте свой ключ ИИ/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Ключ ИИ' }));
  expect(screen.getByLabelText('Ключ API')).toHaveAttribute('type', 'password');
});

it('saves an own key and goes back to the chat', async () => {
  let saved: unknown;
  const user = open({
    'GET /assistant/status': () => ({ ...signedIn(), free: false }),
    'PUT /assistant/key': (body: unknown) => {
      saved = body;
      return null;
    },
  });
  await user.click(await screen.findByRole('button', { name: 'Ключ ИИ' }));
  await user.type(screen.getByLabelText('Ключ API'), 'sk-test');
  const save = screen.getByRole('button', { name: 'Сохранить' });
  expect(save).toBeDisabled();
  await user.type(screen.getByLabelText('Пароль, не короче 8 символов'), 'correct horse');
  await user.type(screen.getByLabelText('Повторите пароль'), 'correct horse');
  await user.click(screen.getByRole('button', { name: 'Сохранить' }));

  await screen.findByRole('button', { name: 'Ключ ИИ' });
  expect(saved).toEqual({
    provider: 'openai',
    model: '',
    key: 'sk-test',
    protect: true,
    password: 'correct horse',
  });
});

it('has a button in the top bar', () => {
  renderPage(<AssistantButton />, {});

  expect(screen.getByRole('button', { name: 'Помощник' })).toBeVisible();
});

it('asks for the password of a protected key', async () => {
  let sent: unknown;
  const own = { provider: 'openai', model: 'm', protected: true, locked: true };
  const user = open({
    'GET /assistant/status': () => ({ ...signedIn(), own }),
    'POST /assistant/unlock': (body: unknown) => {
      sent = body;
      own.locked = false;
      return null;
    },
  });
  await user.type(await screen.findByLabelText('Пароль ключа'), 'correct horse{Enter}');

  expect(await screen.findByLabelText('Ваш вопрос')).toBeVisible();
  expect(sent).toEqual({ password: 'correct horse' });
});
