import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useGetGistQuery, useRestoreGistMutation, useSaveGistMutation } from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';
import ConfirmDialog from '../../shared/ui/ConfirmDialog';
import { openLink } from '../../shared/ui/openLink';
import { useNotify } from '../../shared/ui/useNotify';

export default function GistBackup() {
  const { t, i18n } = useTranslation();
  const { notify } = useNotify();
  const gist = useGetGistQuery();
  const [save, saving] = useSaveGistMutation();
  const [restore, restoring] = useRestoreGistMutation();
  const [asking, setAsking] = useState(false);
  const busy = saving.isLoading || restoring.isLoading;

  async function handleSave() {
    try {
      await save().unwrap();
      notify(t('github.saved'), 'success');
    } catch (error) {
      notify(errorText(t, error), 'error');
    }
  }

  async function handleRestore() {
    setAsking(false);
    try {
      const projects = await restore().unwrap();
      const names = projects.map((project) => project.name).join(', ');
      notify(t('backup.restored', { names }), 'success');
    } catch (error) {
      notify(errorText(t, error), 'error');
    }
  }

  return (
    <Stack sx={{ gap: 1, alignItems: 'flex-start' }}>
      <Typography component="h3" variant="subtitle2">
        {t('github.gist')}
      </Typography>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {t('github.gist_text')}
      </Typography>
      <Typography variant="body2" role="status">
        {gist.error ? (
          errorText(t, gist.error)
        ) : gist.data?.exists ? (
          <Link href={gist.data.url ?? ''} target="_blank" rel="noreferrer" onClick={openLink}>
            {t('github.saved_at', {
              date: new Date(gist.data.updated_at ?? '').toLocaleString(i18n.language),
            })}
          </Link>
        ) : (
          gist.data && t('github.no_copy')
        )}
      </Typography>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        <Button variant="contained" disabled={busy} onClick={() => void handleSave()}>
          {t('github.save')}
        </Button>
        <Button
          variant="outlined"
          disabled={busy || !gist.data?.exists}
          onClick={() => setAsking(true)}
        >
          {t('github.restore')}
        </Button>
      </Stack>
      {asking && (
        <ConfirmDialog
          title={t('github.restore')}
          text={t('backup.restore_text')}
          confirmLabel={t('github.restore')}
          onConfirm={() => void handleRestore()}
          onClose={() => setAsking(false)}
        />
      )}
    </Stack>
  );
}
