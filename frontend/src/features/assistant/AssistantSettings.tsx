import { useState, type FormEvent } from 'react';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import {
  useGetAssistantModelsQuery,
  useRemoveAssistantKeyMutation,
  useSaveAssistantKeyMutation,
} from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';
import type { AssistantProvider, AssistantStatus } from '../../shared/api/types';

export const PROVIDERS: Record<AssistantProvider, { name: string; model: string }> = {
  openai: { name: 'OpenAI', model: 'gpt-6.2-sol' },
  anthropic: { name: 'Claude', model: 'claude-opus-5-6' },
  deepseek: { name: 'DeepSeek', model: 'deepseek-flash' },
  groq: { name: 'Groq', model: 'openai/gpt-oss-120b' },
};

type Props = { saved: AssistantStatus['own']; onDone: () => void };

export default function AssistantSettings({ saved, onDone }: Props) {
  const { t } = useTranslation();
  const [provider, setProvider] = useState<AssistantProvider>(saved?.provider ?? 'openai');
  const [model, setModel] = useState(saved?.model ?? '');
  const [key, setKey] = useState('');
  const [protect, setProtect] = useState(saved?.protected ?? true);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [save, { isLoading, error }] = useSaveAssistantKeyMutation();
  const [remove] = useRemoveAssistantKeyMutation();
  // The list belongs to the saved key.
  const same = saved?.provider === provider;
  const { data: models } = useGetAssistantModelsQuery(undefined, {
    skip: !saved || saved.locked,
  });
  // A password is needed for a new key and when the protection is turned on.
  const sealing = protect && (key.trim() !== '' || !same || !saved?.protected);
  const mismatch = repeat !== '' && repeat !== password;
  const ready = (key.trim() !== '' || same) && (!sealing || (password.length >= 8 && !mismatch));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || (sealing && repeat !== password)) return;
    const result = await save({ provider, model, key, protect, password: sealing ? password : '' });
    if (!result.error) onDone();
  }

  return (
    <Stack component="form" onSubmit={submit} sx={{ gap: 2, pt: 1 }}>
      <Typography variant="subtitle1" component="h3">
        {t('assistant.key_title')}
      </Typography>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {t('assistant.key_text')}
      </Typography>
      <TextField
        select
        size="small"
        label={t('assistant.provider')}
        value={provider}
        onChange={(event) => {
          setProvider(event.target.value as AssistantProvider);
          setModel('');
        }}
      >
        {Object.entries(PROVIDERS).map(([id, item]) => (
          <MenuItem key={id} value={id}>
            {item.name}
          </MenuItem>
        ))}
      </TextField>
      <TextField
        size="small"
        type="password"
        autoComplete="off"
        label={t('assistant.key')}
        helperText={same ? t('assistant.key_keep') : undefined}
        value={key}
        onChange={(event) => setKey(event.target.value)}
      />
      <Autocomplete
        freeSolo
        size="small"
        options={same ? (models?.items ?? []) : []}
        inputValue={model}
        onInputChange={(_, value) => setModel(value)}
        renderInput={(params) => (
          <TextField
            {...params}
            label={t('assistant.model')}
            helperText={t('assistant.model_default', { model: PROVIDERS[provider].model })}
          />
        )}
      />
      <FormControlLabel
        control={
          <Checkbox checked={protect} onChange={(event) => setProtect(event.target.checked)} />
        }
        label={t('assistant.protect')}
      />
      {sealing && (
        <>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {t('assistant.protect_text')}
          </Typography>
          <TextField
            size="small"
            type="password"
            autoComplete="new-password"
            label={t('assistant.password')}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <TextField
            size="small"
            type="password"
            autoComplete="new-password"
            label={t('assistant.password_repeat')}
            error={mismatch}
            helperText={mismatch ? t('assistant.password_mismatch') : undefined}
            value={repeat}
            onChange={(event) => setRepeat(event.target.value)}
          />
        </>
      )}
      {error && <Alert severity="error">{errorText(t, error)}</Alert>}
      <Stack direction="row" sx={{ gap: 1 }}>
        <Button
          type="submit"
          variant="contained"
          disabled={isLoading || !ready || (sealing && repeat !== password)}
        >
          {t('common.save')}
        </Button>
        <Button onClick={onDone}>{t('common.cancel')}</Button>
        {saved && (
          <Button
            color="error"
            sx={{ ml: 'auto' }}
            onClick={async () => {
              await remove();
              onDone();
            }}
          >
            {t('assistant.remove_key')}
          </Button>
        )}
      </Stack>
    </Stack>
  );
}
