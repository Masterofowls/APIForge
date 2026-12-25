import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { useColorScheme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';

export default function ThemeSelect() {
  const { t } = useTranslation();
  const { mode, setMode } = useColorScheme();
  return (
    <TextField
      select
      fullWidth
      size="small"
      label={t('app.theme')}
      value={mode ?? 'system'}
      onChange={(event) => setMode(event.target.value as 'system' | 'light' | 'dark')}
    >
      <MenuItem value="system">{t('app.theme_system')}</MenuItem>
      <MenuItem value="light">{t('app.theme_light')}</MenuItem>
      <MenuItem value="dark">{t('app.theme_dark')}</MenuItem>
    </TextField>
  );
}
