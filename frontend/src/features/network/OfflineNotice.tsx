import { useSyncExternalStore } from 'react';
import Alert from '@mui/material/Alert';
import { useTranslation } from 'react-i18next';

function subscribe(changed: () => void) {
  window.addEventListener('online', changed);
  window.addEventListener('offline', changed);
  return () => {
    window.removeEventListener('online', changed);
    window.removeEventListener('offline', changed);
  };
}

/** Requests to this computer and to the local network still work, so nothing is blocked. */
export default function OfflineNotice() {
  const { t } = useTranslation();
  const online = useSyncExternalStore(subscribe, () => navigator.onLine);
  if (online) return null;
  return (
    <Alert severity="warning" role="status" sx={{ mb: 1, mr: { md: 1 } }}>
      {t('network.offline')}
    </Alert>
  );
}
