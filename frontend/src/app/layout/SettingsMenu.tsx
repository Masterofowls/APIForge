import { useState } from 'react';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Popover from '@mui/material/Popover';
import Stack from '@mui/material/Stack';
import { useTranslation } from 'react-i18next';
import BackupDialog from '../../features/workspace/BackupDialog';
import LanguageSelect from './LanguageSelect';
import ThemeSelect from './ThemeSelect';

export default function SettingsMenu() {
  const { t } = useTranslation();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [backupOpen, setBackupOpen] = useState(false);
  return (
    <>
      <IconButton
        aria-label={t('app.settings')}
        aria-haspopup="dialog"
        aria-expanded={anchor !== null}
        onClick={(event) => setAnchor(event.currentTarget)}
      >
        <SettingsOutlinedIcon sx={{ fontSize: 20 }} />
      </IconButton>
      <Popover
        open={anchor !== null}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{
          paper: {
            role: 'dialog',
            'aria-label': t('app.settings'),
            sx: {
              border: '1px solid',
              borderColor: 'divider',
              boxShadow: 'var(--template-palette-baseShadow)',
            },
          },
        }}
      >
        <Stack sx={{ p: 2, gap: 2, width: 240 }}>
          <LanguageSelect />
          <ThemeSelect />
          <Button
            variant="outlined"
            onClick={() => {
              setAnchor(null);
              setBackupOpen(true);
            }}
          >
            {t('backup.title')}
          </Button>
        </Stack>
      </Popover>
      {backupOpen && <BackupDialog onClose={() => setBackupOpen(false)} />}
    </>
  );
}
