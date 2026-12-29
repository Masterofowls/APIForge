import { useState } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useAppDispatch } from '../../app/store';
import { useExportFolderMutation, useImportFolderMutation } from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';
import { useNotify } from '../../shared/ui/useNotify';
import { projectSelected } from '../requests/workspaceSlice';
import { useProject } from './useProject';

const remembered = (projectId: string) => `apiforge.folder.${projectId}`;

/** The current project as YAML files that can be kept in Git. */
export default function FolderFiles() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const project = useProject();
  const { notify } = useNotify();
  const [exportFolder, exporting] = useExportFolderMutation();
  const [importFolder, importing] = useImportFolderMutation();
  const [path, setPath] = useState(() => localStorage.getItem(remembered(project.id)) ?? '');
  const [prune, setPrune] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bridge = window.desktop;
  const pending = exporting.isLoading || importing.isLoading;

  async function run(action: () => Promise<string>) {
    setError(null);
    try {
      notify(await action());
    } catch (failure) {
      setError(errorText(t, failure));
    }
  }

  const exportFiles = () =>
    run(async () => {
      const result = await exportFolder({ project_id: project.id, path: path.trim() }).unwrap();
      localStorage.setItem(remembered(project.id), path.trim());
      const left = result.attachments
        ? ` ${t('folder.attachments', { count: result.attachments })}`
        : '';
      return t('folder.exported', { count: result.written }) + left;
    });

  const importFiles = () =>
    run(async () => {
      const result = await importFolder({ path: path.trim(), prune }).unwrap();
      localStorage.setItem(remembered(result.project.id), path.trim());
      dispatch(projectSelected(result.project.id));
      return t('folder.imported', {
        name: result.project.name,
        changed: result.changed,
        removed: result.removed,
        kept: result.kept,
      });
    });

  async function choose() {
    const chosen = await bridge?.pickFolder();
    if (chosen) setPath(chosen);
  }

  return (
    <Stack component="section" aria-labelledby="folder-title" sx={{ gap: 1 }}>
      <Typography id="folder-title" component="h3" variant="subtitle1">
        {t('folder.title')}
      </Typography>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {t('folder.text', { name: project.name })}
      </Typography>
      <Stack direction="row" sx={{ gap: 1, alignItems: 'center' }}>
        <TextField
          label={t('folder.path')}
          value={path}
          onChange={(event) => setPath(event.target.value)}
          size="small"
          fullWidth
        />
        {bridge && <Button onClick={() => void choose()}>{t('folder.choose')}</Button>}
      </Stack>
      <FormControlLabel
        label={t('folder.prune')}
        control={<Checkbox checked={prune} onChange={(event) => setPrune(event.target.checked)} />}
      />
      {prune && <Alert severity="warning">{t('folder.prune_warning')}</Alert>}
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        <Button
          variant="outlined"
          loading={exporting.isLoading}
          disabled={pending || !path.trim()}
          onClick={() => void exportFiles()}
        >
          {t('folder.export')}
        </Button>
        <Button
          variant="outlined"
          loading={importing.isLoading}
          disabled={pending || !path.trim()}
          onClick={() => void importFiles()}
        >
          {t('folder.import')}
        </Button>
      </Stack>
      {error && <Alert severity="error">{error}</Alert>}
    </Stack>
  );
}
