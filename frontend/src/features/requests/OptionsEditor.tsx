import { useState } from 'react';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import { useTranslation } from 'react-i18next';
import type { RequestSpec } from '../../shared/api/types';

type Options = RequestSpec['options'];
type Props = { options: Options; onChange: (options: Options) => void };

const toMilliseconds = (text: string) => Math.round(Number(text.replace(',', '.')) * 1000);
const isValid = (ms: number) => ms >= 100 && ms <= 600_000;

export default function OptionsEditor({ options, onChange }: Props) {
  const { t } = useTranslation();
  const [timeout, setTimeoutText] = useState(String(options.timeout_ms / 1000));

  function handleTimeout(text: string) {
    setTimeoutText(text);
    const ms = toMilliseconds(text);
    if (isValid(ms)) onChange({ ...options, timeout_ms: ms });
  }

  return (
    <Stack sx={{ gap: 1.5, alignItems: 'flex-start' }}>
      <TextField
        size="small"
        label={t('requests.timeout')}
        value={timeout}
        onChange={(event) => handleTimeout(event.target.value)}
        error={!isValid(toMilliseconds(timeout))}
        helperText={t('requests.timeout_range')}
        slotProps={{ htmlInput: { inputMode: 'decimal' } }}
      />
      <FormControlLabel
        label={t('requests.follow_redirects')}
        control={
          <Switch
            checked={options.follow_redirects}
            onChange={(event) => onChange({ ...options, follow_redirects: event.target.checked })}
          />
        }
      />
      <FormControlLabel
        label={t('requests.use_cookies')}
        control={
          <Switch
            checked={options.use_cookies}
            onChange={(event) => onChange({ ...options, use_cookies: event.target.checked })}
          />
        }
      />
      <FormControlLabel
        label={t('requests.verify_tls')}
        control={
          <Switch
            checked={options.verify_tls}
            onChange={(event) => onChange({ ...options, verify_tls: event.target.checked })}
          />
        }
      />
      {!options.verify_tls && <FormHelperText error>{t('requests.verify_tls_off')}</FormHelperText>}
    </Stack>
  );
}
