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
import type { DesktopBridge, NewVersion } from '../../shared/desktop/bridge';

export const RELEASES_URL = 'https://github.com/Masterofowls/APIForge/releases/latest';

type State =
  | { step: 'checking' }
  | { step: 'check_failed' }
  | { step: 'checked'; found: NewVersion | null; installFailed: boolean }
  | { step: 'installing'; percent: number };

type Props = { desktop: DesktopBridge; onClose: () => void };

export default function UpdateDialog({ desktop, onClose }: Props) {
  const { t } = useTranslation();
  const [state, setState] = useState<State>({ step: 'checking' });
  const [attempt, setAttempt] = useState(0);
  const { version: current, canUpdate } = desktop.getState();

  useEffect(() => {
    let active = true;
    async function check() {
      try {
        const found = await desktop.checkUpdate();
        if (active) setState({ step: 'checked', found, installFailed: false });
      } catch (error) {
        console.error('[updates] check failed', error);
        if (active) setState({ step: 'check_failed' });
      }
    }
    // A copy that was not installed cannot be updated from inside.
    if (canUpdate) void check();
    return () => {
      active = false;
    };
  }, [desktop, canUpdate, attempt]);

  function handleRetry() {
    setState({ step: 'checking' });
    setAttempt((value) => value + 1);
  }

  async function handleInstall(found: NewVersion) {
    setState({ step: 'installing', percent: 0 });
    try {
      await desktop.installUpdate((percent) => setState({ step: 'installing', percent }));
    } catch (error) {
      console.error('[updates] install failed', error);
      setState({ step: 'checked', found, installFailed: true });
    }
  }

  async function handleOpenPage() {
    try {
      await desktop.openExternal(RELEASES_URL);
    } catch (error) {
      console.error('[updates] release page did not open', error);
    }
  }

  const found = state.step === 'checked' ? state.found : null;
  const needsPage = !canUpdate || (state.step === 'checked' && state.installFailed);
  return (
    <Dialog
      open
      onClose={state.step === 'installing' ? undefined : onClose}
      fullWidth
      maxWidth="xs"
    >
      <DialogTitle>{t('updates.title')}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {!canUpdate && <Typography role="status">{t('updates.portable_hint')}</Typography>}
        {canUpdate && state.step === 'checking' && (
          <Stack direction="row" role="status" sx={{ gap: 1.5, alignItems: 'center' }}>
            <CircularProgress size={20} aria-hidden />
            {t('updates.checking')}
          </Stack>
        )}
        {state.step === 'check_failed' && (
          <Alert severity="error">{t('updates.check_failed')}</Alert>
        )}
        {state.step === 'checked' && !found && (
          <Typography role="status">{t('updates.latest', { version: current })}</Typography>
        )}
        {found && (
          <>
            <Typography role="status">
              {t('updates.available', { version: found.version, current })}
            </Typography>
            <Typography sx={{ color: 'text.secondary' }}>{t('updates.restart_hint')}</Typography>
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
          {needsPage && (
            <Button onClick={() => void handleOpenPage()}>{t('updates.open_page')}</Button>
          )}
          {found && (
            <Button variant="contained" onClick={() => void handleInstall(found)}>
              {t('updates.install')}
            </Button>
          )}
        </DialogActions>
      )}
    </Dialog>
  );
}
