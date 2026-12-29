import { useEffect } from 'react';
import CloudOffRoundedIcon from '@mui/icons-material/CloudOffRounded';
import CloudQueueRoundedIcon from '@mui/icons-material/CloudQueueRounded';
import IconButton from '@mui/material/IconButton';
import { useTranslation } from 'react-i18next';
import { useSetOfflineMutation } from '../../shared/api/api';
import { chooseOffline, useOffline } from '../../shared/ui/offline';

/** Shows the state of the network and keeps the backend in the same mode. */
export default function OfflineButton() {
  const { t } = useTranslation();
  const { offline, noNetwork, manual } = useOffline();
  const [setOffline] = useSetOfflineMutation();

  useEffect(() => {
    void setOffline(offline);
  }, [offline, setOffline]);

  const label = t(noNetwork ? 'network.no_network' : 'network.offline_mode');
  return (
    <IconButton
      size="small"
      aria-label={label}
      title={label}
      aria-pressed={offline}
      color={offline ? 'warning' : 'default'}
      // Without a network there is nothing to switch back to.
      disabled={noNetwork}
      onClick={() => chooseOffline(!manual)}
    >
      {offline ? <CloudOffRoundedIcon /> : <CloudQueueRoundedIcon />}
    </IconButton>
  );
}
