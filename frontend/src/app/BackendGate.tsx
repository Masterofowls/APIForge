import { useEffect, useState, type ReactNode } from 'react';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { useTranslation } from 'react-i18next';
import { connectBackend } from '../shared/api/backend';
import Skeletons from '../shared/ui/Skeletons';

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
  if (status === 'connecting') {
    return (
      <Box component="main">
        <Box component="span" role="status" sx={{ position: 'absolute', clipPath: 'inset(50%)' }}>
          {t('app.connecting')}
        </Box>
        <Skeletons shape="window" />
      </Box>
    );
  }
  return (
    <Stack
      component="main"
      sx={{ minHeight: '100dvh', alignItems: 'center', justifyContent: 'center', p: 2 }}
    >
      <Alert severity="error" sx={{ maxWidth: 520 }}>
        <AlertTitle>{t('app.connect_failed')}</AlertTitle>
        {t('app.connect_failed_hint')}
      </Alert>
    </Stack>
  );
}
