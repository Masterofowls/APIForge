import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormHelperText from '@mui/material/FormHelperText';
import TextField from '@mui/material/TextField';
import { useTranslation } from 'react-i18next';
import { useAppDispatch } from '../../app/store';
import {
  useGetGitHubAccountQuery,
  useParseCurlMutation,
  usePreviewImportMutation,
} from '../../shared/api/api';
import type { ImportPreview } from '../../shared/api/types';
import { errorText } from '../../shared/api/errors';
import { monoFamily } from '../../shared/theme/themePrimitives';
import { useNotify } from '../../shared/ui/useNotify';
import RepositoryPicker from '../github/RepositoryPicker';
import { isCurl, nameFromUrl } from '../requests/spec';
import { draftCreated } from '../requests/workspaceSlice';
import ImportPreviewView from './ImportPreviewView';
import ImportZone from './ImportZone';
import { useImport, type ImportReport } from './useImport';
import { useProject } from './useProject';

type Props = { onClose: () => void; onDone: () => void };
type Source = { content: string } | { url: string };

export default function ImportDialog({ onClose, onDone }: Props) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const project = useProject();
  const { notify } = useNotify();
  const { importText, importFiles } = useImport();
  const [parseCurl] = useParseCurlMutation();
  const [previewImport] = usePreviewImportMutation();
  const { data: github } = useGetGitHubAccountQuery();
  const [browsing, setBrowsing] = useState(false);
  const [found, setFound] = useState<{ source: Source; preview: ImportPreview } | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  function finish(message: string, severity: ImportReport['severity']) {
    onClose();
    onDone();
    notify(message, severity);
  }

  async function show(from: Source) {
    const preview = await previewImport({ projectId: project.id, ...from }).unwrap();
    setFound({ source: from, preview });
    setPending(false);
  }

  async function pick(content: string) {
    setError(null);
    try {
      await show({ content });
      setBrowsing(false);
    } catch (failure) {
      setError(errorText(t, failure));
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const source = text.trim();
    setPending(true);
    setError(null);
    try {
      if (found) {
        const report = await importText(found.source);
        finish(report.text, report.severity);
        return;
      }
      if (isCurl(source)) {
        const { spec, files_skipped } = await parseCurl(source).unwrap();
        dispatch(draftCreated(project.id, { spec, name: nameFromUrl(spec.url) }));
        onClose();
        onDone();
        if (files_skipped) notify(t('requests.curl_files', { count: files_skipped }), 'info');
        return;
      }
      const isLink = /^https?:\/\/\S+$/i.test(source);
      await show(isLink ? { url: source } : { content: source });
    } catch (failure) {
      setError(errorText(t, failure));
      setPending(false);
    }
  }

  async function addFiles(files: File[]) {
    if (files.length === 0) return;
    setPending(true);
    setError(null);
    // One description can be looked through first; several files and backups go in at once.
    if (files.length === 1 && /\.(json|ya?ml)$/i.test(files[0].name)) {
      try {
        await show({ content: await files[0].text() });
      } catch (failure) {
        setError(errorText(t, failure));
        setPending(false);
      }
      return;
    }
    const { text: report, severity } = await importFiles(files);
    finish(report, severity);
  }

  function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    void addFiles(files);
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={handleSubmit}>
        <DialogTitle>{t('collections.import')}</DialogTitle>
        <DialogContent sx={{ display: 'grid', gap: 2 }}>
          {found ? (
            <>
              <ImportPreviewView preview={found.preview} />
              {error && (
                <FormHelperText error role="alert">
                  {error}
                </FormHelperText>
              )}
            </>
          ) : browsing ? (
            <>
              <RepositoryPicker onPick={(content) => void pick(content)} />
              {error && (
                <FormHelperText error role="alert">
                  {error}
                </FormHelperText>
              )}
            </>
          ) : (
            <>
              <ImportZone
                disabled={pending}
                onBrowse={() => fileInput.current?.click()}
                onFiles={(files) => void addFiles(files)}
              />
              <TextField
                autoFocus
                fullWidth
                multiline
                minRows={3}
                maxRows={10}
                label={t('collections.import_field')}
                placeholder="curl https://api.example.com/orders"
                value={text}
                onChange={(event) => setText(event.target.value)}
                error={error !== null}
                helperText={error ?? t('collections.import_text')}
                slotProps={{
                  htmlInput: {
                    spellCheck: false,
                    style: { fontFamily: monoFamily, fontSize: 13 },
                  },
                }}
              />
            </>
          )}
          <input
            ref={fileInput}
            type="file"
            multiple
            accept=".json,.yaml,.yml,.apiforge,.zip"
            hidden
            aria-label={t('collections.import_files')}
            onChange={handleFiles}
          />
        </DialogContent>
        <DialogActions>
          {found && (
            <Button
              disabled={pending}
              onClick={() => {
                setFound(null);
                setError(null);
              }}
              sx={{ mr: 'auto' }}
            >
              {t('import.back')}
            </Button>
          )}
          {!found && github?.connected && (
            <Button
              sx={{ mr: 'auto' }}
              onClick={() => {
                setBrowsing(!browsing);
                setError(null);
              }}
            >
              {browsing ? t('import.back') : t('github.from')}
            </Button>
          )}
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="contained" disabled={pending || (!found && !text.trim())}>
            {found ? t('collections.import_short') : t('import.next')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
