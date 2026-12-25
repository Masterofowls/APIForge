import { useEffect, useState } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import {
  checkUpdate,
  installUpdate,
  openReleasePage,
  type UpdateStatus,
} from '../../shared/api/updates';

type State =
  | { step: 'checking' }
  | { step: 'check_failed' }
  | { step: 'checked'; status: UpdateStatus; installFailed: boolean }
  | { step: 'installing'; percent: number };

export default function UpdateDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [state, setState] = useState<State>({ step: 'checking' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    async function check() {
      try {
        const status = await checkUpdate();
        if (active) setState({ step: 'checked', status, installFailed: false });
      } catch (error) {
        console.error('[updates] check failed', error);
        if (active) setState({ step: 'check_failed' });
      }
    }
    void check();
    return () => {
      active = false;
    };
  }, [attempt]);

  function handleRetry() {
    setState({ step: 'checking' });
    setAttempt((value) => value + 1);
  }

  async function handleInstall(status: UpdateStatus) {
    setState({ step: 'installing', percent: 0 });
    try {
      await installUpdate((percent) => setState({ step: 'installing', percent }));
    } catch (error) {
      console.error('[updates] install failed', error);
      setState({ step: 'checked', status, installFailed: true });
    }
  }

  async function handleOpenPage() {
    try {
      await openReleasePage();
    } catch (error) {
      console.error('[updates] release page did not open', error);
    }
  }

  const available = state.step === 'checked' && state.status.newVersion ? state.status : null;
  return (
    <Dialog
      open
      onClose={state.step === 'installing' ? undefined : onClose}
      fullWidth
      maxWidth="xs"
    >
      <DialogTitle>{t('updates.title')}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {state.step === 'checking' && (
          <Stack direction="row" role="status" sx={{ gap: 1.5, alignItems: 'center' }}>
            <CircularProgress size={20} aria-hidden />
            {t('updates.checking')}
          </Stack>
        )}
        {state.step === 'check_failed' && (
          <Alert severity="error">{t('updates.check_failed')}</Alert>
        )}
        {state.step === 'checked' && !available && (
          <Typography role="status">
            {t('updates.latest', { version: state.status.currentVersion })}
          </Typography>
        )}
        {available && (
          <>
            <Typography role="status">
              {t('updates.available', {
                version: available.newVersion,
                current: available.currentVersion,
              })}
            </Typography>
            <Typography sx={{ color: 'text.secondary' }}>
              {available.canInstall ? t('updates.restart_hint') : t('updates.portable_hint')}
            </Typography>
            {state.step === 'checked' && state.installFailed && (
              <Alert severity="error">{t('updates.install_failed')}</Alert>
            )}
          </>
        )}
        {state.step === 'installing' && (
          <>
            <Typography role="status">
              {state.percent < 100 ? t('updates.downloading') : t('updates.installing')}
            </Typography>
            <LinearProgress
              aria-label={t('updates.downloading')}
              variant={state.percent > 0 && state.percent < 100 ? 'determinate' : 'indeterminate'}
              value={state.percent}
            />
          </>
        )}
      </DialogContent>
      {state.step !== 'installing' && (
        <DialogActions>
          <Button onClick={onClose}>{t('common.close')}</Button>
          {state.step === 'check_failed' && (
            <Button variant="contained" onClick={handleRetry}>
              {t('common.retry')}
            </Button>
          )}
          {available && (
            <Button
              variant={available.canInstall ? 'text' : 'contained'}
              onClick={() => void handleOpenPage()}
            >
              {t('updates.open_page')}
            </Button>
          )}
          {available?.canInstall && (
            <Button variant="contained" onClick={() => void handleInstall(available)}>
              {t('updates.install')}
            </Button>
          )}
        </DialogActions>
      )}
    </Dialog>
  );
}
