import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { useTranslation } from 'react-i18next';
import { useThemeChoice } from '../../shared/theme/themeChoice';
import { THEMES } from '../../shared/theme/themes';

export default function ThemeSelect() {
  const { t } = useTranslation();
  const { id, choose } = useThemeChoice();
  return (
    <TextField
      select
      fullWidth
      size="small"
      label={t('app.theme')}
      value={id}
      onChange={(event) => choose(event.target.value)}
    >
      <MenuItem value="system">{t('app.theme_system')}</MenuItem>
      {THEMES.map((theme) => (
        <MenuItem key={theme.id} value={theme.id}>
          {theme.name}
        </MenuItem>
      ))}
    </TextField>
  );
}
