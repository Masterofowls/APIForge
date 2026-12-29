import Alert from '@mui/material/Alert';
import { useTranslation } from 'react-i18next';
import { useOffline } from '../../shared/ui/offline';

export default function OfflineNotice() {
  const { t } = useTranslation();
  const { offline, noNetwork } = useOffline();
  if (!offline) return null;
  return (
    <Alert severity="warning" role="status" sx={{ mb: 1, mr: { md: 1 } }}>
      {t(noNetwork ? 'network.offline' : 'network.offline_manual')}
    </Alert>
  );
}
