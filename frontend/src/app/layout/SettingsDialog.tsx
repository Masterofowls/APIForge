import { useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { useTranslation } from 'react-i18next';
import DesktopSettings from '../../features/desktop/DesktopSettings';
import UpdateDialog from '../../features/desktop/UpdateDialog';
import { useFoundUpdate } from '../../features/desktop/foundUpdate';
import BackupDialog from '../../features/workspace/BackupDialog';
import CookieList from '../../features/network/CookieList';
import NetworkSettingsForm from '../../features/network/NetworkSettingsForm';
import LanguageSelect from './LanguageSelect';
import ThemeSelect from './ThemeSelect';
import { appearSx } from '../../shared/ui/motion';

/** The settings, a window over the current page. */
type Props = { onClose: () => void };

export default function SettingsDialog({ onClose }: Props) {
  const { t } = useTranslation();
  const [section, setSection] = useState('appearance');
  const [backupOpen, setBackupOpen] = useState(false);
  const [updateOpen, setUpdateOpen] = useState(false);
  const found = useFoundUpdate();
  const desktop = window.desktop;
  const sections = ['appearance', ...(desktop ? ['program'] : []), 'network', 'cookies', 'data'];
  return (
    <Dialog open fullWidth maxWidth="md" onClose={onClose} aria-labelledby="settings-title">
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', p: 2 }}>
        <Typography id="settings-title" component="h2" variant="h6">
          {t('app.settings')}
        </Typography>
        <IconButton size="small" aria-label={t('common.close')} onClick={onClose}>
          <CloseRoundedIcon fontSize="small" />
        </IconButton>
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ minHeight: 360 }}>
        <Tabs
          orientation="vertical"
          value={section}
          onChange={(_, value: string) => setSection(value)}
          aria-label={t('app.settings')}
          sx={{ flexShrink: 0, width: { sm: 180 }, px: 1 }}
        >
          {sections.map((name) => (
            <Tab key={name} value={name} label={t(`settings.${name}`)} />
          ))}
        </Tabs>
        <Box
          key={section}
          role="tabpanel"
          sx={{
            ...appearSx,
            flexGrow: 1,
            minWidth: 0,
            maxHeight: '70dvh',
            overflow: 'auto',
            px: 3,
            pb: 3,
            pt: 1,
          }}
        >
          <Stack sx={{ gap: 2, maxWidth: 420 }}>
            {section === 'appearance' && (
              <>
                <ThemeSelect />
                <LanguageSelect />
              </>
            )}
            {section === 'program' && desktop && (
              <DesktopSettings
                desktop={desktop}
                found={found}
                onUpdates={() => setUpdateOpen(true)}
              />
            )}
            {section === 'network' && <NetworkSettingsForm />}
            {section === 'cookies' && <CookieList />}
            {section === 'data' && (
              <Button variant="outlined" onClick={() => setBackupOpen(true)}>
                {t('backup.title')}
              </Button>
            )}
          </Stack>
        </Box>
      </Stack>
      {backupOpen && <BackupDialog onClose={() => setBackupOpen(false)} />}
      {desktop && updateOpen && (
        <UpdateDialog desktop={desktop} onClose={() => setUpdateOpen(false)} />
      )}
    </Dialog>
  );
}
