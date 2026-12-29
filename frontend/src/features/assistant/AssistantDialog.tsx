import { useState, type FormEvent, type KeyboardEvent } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useAskAssistantMutation, useGetAssistantQuery } from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';
import type { ChatMessage } from '../../shared/api/types';
import { setOverlays, useOverlays } from '../../shared/ui/overlays';
import AssistantSettings, { PROVIDERS } from './AssistantSettings';
import AssistantUnlock from './AssistantUnlock';

/** Stays in the tree while closed, so the conversation is still there on the next opening. */
export default function AssistantDialog() {
  const { t } = useTranslation();
  const { assistant } = useOverlays();
  const { data: status, error: statusError } = useGetAssistantQuery();
  const [ask, { isLoading }] = useAskAssistantMutation();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [failure, setFailure] = useState<unknown>(null);
  const [editing, setEditing] = useState(false);
  const close = () => setOverlays({ assistant: false });
  const own = status?.own;
  const left = status ? status.limit - status.used : 0;
  // An own key has no limit of messages.
  const allowed = Boolean(own) || (Boolean(status?.free) && left > 0);
  const chatting = Boolean(status?.connected) && !editing;
  const needsKey = chatting && !own && !status?.free;
  const locked = chatting && Boolean(own?.locked);
  const ready = chatting && !locked && allowed && !isLoading && text.trim() !== '';

  async function send(event?: FormEvent) {
    event?.preventDefault();
    if (!ready) return;
    const question: ChatMessage = { role: 'user', content: text.trim() };
    const sent = [...messages, question];
    setMessages(sent);
    setText('');
    setFailure(null);
    try {
      const { reply } = await ask(sent.slice(-6)).unwrap();
      setMessages([...sent, { role: 'assistant', content: reply }]);
    } catch (error) {
      // The question goes back into the field to be sent again.
      setMessages(messages);
      setText(question.content);
      setFailure(error);
    }
  }

  function handleKey(event: KeyboardEvent) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  }

  const shown = failure ?? statusError;

  return (
    <Dialog
      open={assistant}
      fullWidth
      maxWidth="sm"
      onClose={close}
      aria-labelledby="assistant-title"
    >
      <DialogTitle id="assistant-title">{t('assistant.title')}</DialogTitle>
      <DialogContent sx={{ height: 'min(440px, 55vh)' }}>
        {editing && status?.connected ? (
          <AssistantSettings saved={status.own} onDone={() => setEditing(false)} />
        ) : null}
        <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }} hidden={editing}>
          {t('assistant.intro')}
        </Typography>
        <Stack role="log" sx={{ gap: 1.5 }} hidden={editing}>
          {messages.map((message, index) => (
            <Box key={index}>
              <Typography variant="subtitle2" component="p">
                {t(message.role === 'user' ? 'assistant.you' : 'assistant.title')}
              </Typography>
              <Typography
                variant="body2"
                sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', userSelect: 'text' }}
              >
                {message.content}
              </Typography>
            </Box>
          ))}
        </Stack>
        {isLoading && <LinearProgress aria-label={t('assistant.thinking')} sx={{ mt: 2 }} />}
        {shown !== null && shown !== undefined && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {errorText(t, shown)}
          </Alert>
        )}
        {needsKey && (
          <Alert severity="info" sx={{ mt: 2 }}>
            {t('assistant.need_key')}
          </Alert>
        )}
        {locked && <AssistantUnlock />}
        {status && !status.connected && (
          <Alert
            severity="info"
            sx={{ mt: 2 }}
            action={
              <Button
                color="inherit"
                size="small"
                onClick={() => setOverlays({ assistant: false, github: 'login' })}
              >
                {t('github.sign_in')}
              </Button>
            }
          >
            {t('assistant.sign_in_text')}
          </Alert>
        )}
      </DialogContent>
      <DialogActions sx={{ display: 'block', px: 3, pb: 2 }}>
        {chatting && !needsKey && !locked && (
          <Box component="form" onSubmit={send}>
            <Stack direction="row" sx={{ gap: 1, alignItems: 'flex-end' }}>
              <TextField
                autoFocus
                fullWidth
                multiline
                maxRows={5}
                size="small"
                label={t('assistant.message')}
                value={text}
                disabled={!allowed}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={handleKey}
                slotProps={{ htmlInput: { maxLength: 2000 } }}
              />
              <Button type="submit" variant="contained" disabled={!ready}>
                {t('requests.send')}
              </Button>
            </Stack>
            <Typography
              variant="caption"
              role="status"
              sx={{ color: allowed ? 'text.secondary' : 'warning.main' }}
            >
              {own
                ? t('assistant.own', { provider: PROVIDERS[own.provider].name, model: own.model })
                : allowed
                  ? t('assistant.left', { left, limit: status?.limit })
                  : t('assistant.used_up')}
            </Typography>
          </Box>
        )}
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1 }}>
          {chatting && (
            <Button sx={{ mr: 'auto' }} onClick={() => setEditing(true)}>
              {t('assistant.key_button')}
            </Button>
          )}
          <Button onClick={close}>{t('common.close')}</Button>
        </Box>
      </DialogActions>
    </Dialog>
  );
}
