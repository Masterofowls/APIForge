import { useEffect, useState, type ReactNode } from 'react';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import CircularProgress from '@mui/material/CircularProgress';
import Stack from '@mui/material/Stack';
import { useTranslation } from 'react-i18next';
import { connectBackend } from '../shared/api/backend';

export default function BackendGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<'connecting' | 'ready' | 'failed'>('connecting');

  useEffect(() => {
    let active = true;
    async function connect() {
      try {
        await connectBackend();
        if (active) setStatus('ready');
      } catch (error) {
        console.error('[backend] start failed', error);
        if (active) setStatus('failed');
      }
    }
    void connect();
    return () => {
      active = false;
    };
  }, []);

  if (status === 'ready') return children;
  return (
    <Stack
      component="main"
      sx={{ minHeight: '100dvh', alignItems: 'center', justifyContent: 'center', gap: 2, p: 2 }}
    >
      {status === 'connecting' ? (
        <>
          <CircularProgress size={28} aria-hidden />
          <span role="status">{t('app.connecting')}</span>
        </>
      ) : (
        <Alert severity="error" sx={{ maxWidth: 520 }}>
          <AlertTitle>{t('app.connect_failed')}</AlertTitle>
          {t('app.connect_failed_hint')}
        </Alert>
      )}
    </Stack>
  );
}
