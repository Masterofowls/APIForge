import { useState, type FormEvent } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useUnlockAssistantMutation } from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';

export default function AssistantUnlock() {
  const { t } = useTranslation();
  const [password, setPassword] = useState('');
  const [unlock, { isLoading, error }] = useUnlockAssistantMutation();

  function submit(event: FormEvent) {
    event.preventDefault();
    if (password) void unlock(password);
  }

  return (
    <Stack component="form" onSubmit={submit} sx={{ gap: 2, mt: 2 }}>
      <Typography variant="body2">{t('assistant.unlock_text')}</Typography>
      <TextField
        autoFocus
        size="small"
        type="password"
        autoComplete="current-password"
        label={t('assistant.unlock_password')}
        value={password}
        onChange={(event) => setPassword(event.target.value)}
      />
      {error && <Alert severity="error">{errorText(t, error)}</Alert>}
      <Button type="submit" variant="contained" disabled={isLoading || !password}>
        {t('assistant.unlock')}
      </Button>
    </Stack>
  );
}
