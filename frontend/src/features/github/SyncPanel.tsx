import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useGetSyncQuery, useRunSyncMutation, useSetSyncMutation } from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';
import { openLink } from '../../shared/ui/openLink';
import { useNotify } from '../../shared/ui/useNotify';

export default function SyncPanel() {
  const { t, i18n } = useTranslation();
  const { notify, notifyError } = useNotify();
  const sync = useGetSyncQuery();
  const [setAuto] = useSetSyncMutation();
  const [run, running] = useRunSyncMutation();

  async function handleSync() {
    try {
      const { received, sent, conflicts } = await run().unwrap();
      notify(
        t(conflicts ? 'sync.conflicts' : 'sync.done', { received, sent, conflicts }),
        conflicts ? 'info' : 'success',
      );
    } catch (error) {
      notifyError(error);
    }
  }

  return (
    <Stack sx={{ gap: 1, alignItems: 'flex-start' }}>
      <Typography component="h3" variant="subtitle2">
        {t('sync.title')}
      </Typography>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {t('sync.text')}
      </Typography>
      <FormControlLabel
        label={t('sync.auto')}
        control={
          <Switch
            checked={sync.data?.auto ?? false}
            disabled={!sync.data}
            onChange={(event) => {
              setAuto(event.target.checked).unwrap().catch(notifyError);
            }}
          />
        }
      />
      <Typography variant="body2" role="status">
        {sync.error ? (
          errorText(t, sync.error)
        ) : sync.data?.synced_at ? (
          <Link href={sync.data.url ?? ''} target="_blank" rel="noreferrer" onClick={openLink}>
            {t('sync.last', {
              date: new Date(sync.data.synced_at).toLocaleString(i18n.language),
            })}
          </Link>
        ) : (
          sync.data && t('sync.never')
        )}
      </Typography>
      <Button variant="contained" loading={running.isLoading} onClick={() => void handleSync()}>
        {t('sync.now')}
      </Button>
    </Stack>
  );
}
