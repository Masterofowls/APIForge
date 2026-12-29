import { useRef, useState, type ChangeEvent } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useAppDispatch } from '../../app/store';
import { useCreateBackupMutation, useRestoreBackupMutation } from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';
import { useNotify } from '../../shared/ui/useNotify';
import { projectSelected } from '../requests/workspaceSlice';
import FolderFiles from './FolderFiles';
import { useProject } from './useProject';

export default function BackupDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const project = useProject();
  const { notify } = useNotify();
  const [createBackup, creating] = useCreateBackupMutation();
  const [restoreBackup, restoring] = useRestoreBackupMutation();
  const [scope, setScope] = useState<'all' | 'project'>('all');
  const [secrets, setSecrets] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const pending = creating.isLoading || restoring.isLoading;

  async function handleCreate() {
    setError(null);
    try {
      await createBackup({ projectId: scope === 'all' ? null : project.id, secrets }).unwrap();
    } catch (failure) {
      setError(errorText(t, failure));
    }
  }

  async function handleRestore(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const projects = await restoreBackup(file).unwrap();
      if (projects[0]) dispatch(projectSelected(projects[0].id));
      notify(t('backup.restored', { names: projects.map((item) => item.name).join(', ') }));
      onClose();
    } catch (failure) {
      setError(errorText(t, failure));
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t('backup.title')}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Typography sx={{ color: 'text.secondary' }}>{t('backup.text')}</Typography>
        <TextField
          select
          label={t('backup.scope')}
          value={scope}
          onChange={(event) => setScope(event.target.value as typeof scope)}
          margin="dense"
        >
          <MenuItem value="all">{t('backup.scope_all')}</MenuItem>
          <MenuItem value="project">{project.name}</MenuItem>
        </TextField>
        <FormControlLabel
          label={t('backup.secrets')}
          control={
            <Checkbox checked={secrets} onChange={(event) => setSecrets(event.target.checked)} />
          }
        />
        {secrets && <Alert severity="warning">{t('backup.secrets_warning')}</Alert>}
        <Button
          variant="contained"
          loading={creating.isLoading}
          disabled={pending}
          onClick={() => void handleCreate()}
          sx={{ alignSelf: 'flex-start' }}
        >
          {t('backup.create')}
        </Button>
        <Divider sx={{ my: 1 }} />
        <Typography sx={{ color: 'text.secondary' }}>{t('backup.restore_text')}</Typography>
        <Button
          variant="outlined"
          loading={restoring.isLoading}
          disabled={pending}
          onClick={() => fileInput.current?.click()}
          sx={{ alignSelf: 'flex-start' }}
        >
          {t('backup.restore')}
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept=".apiforge,.zip"
          hidden
          aria-label={t('backup.restore')}
          onChange={(event) => void handleRestore(event)}
        />
        {error && <Alert severity="error">{error}</Alert>}
        <Divider sx={{ my: 1 }} />
        <FolderFiles />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.close')}</Button>
      </DialogActions>
    </Dialog>
  );
}
