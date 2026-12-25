import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useAppDispatch } from '../../app/store';
import { useImportDocumentMutation, useParseCurlMutation } from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';
import type { ImportResult } from '../../shared/api/types';
import { monoFamily } from '../../shared/theme/themePrimitives';
import { useNotify } from '../../shared/ui/useNotify';
import { isCurl, nameFromUrl } from '../requests/spec';
import { draftCreated, environmentSelected } from '../requests/workspaceSlice';
import { useProject } from './useProject';

type Props = { onClose: () => void; onDone: () => void };

export default function ImportDialog({ onClose, onDone }: Props) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const project = useProject();
  const { notify } = useNotify();
  const [importDocument] = useImportDocumentMutation();
  const [parseCurl] = useParseCurlMutation();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  /** The imported requests take their variables from the environment that came with them. */
  function selectEnvironment({ collection_name, environment_id }: ImportResult) {
    if (collection_name === null || !environment_id) return;
    dispatch(environmentSelected({ projectId: project.id, environmentId: environment_id }));
  }

  function describe(result: ImportResult): string {
    if (result.collection_name === null) {
      return t('collections.import_environment_done', { name: result.environment_name });
    }
    const lines = [
      t('collections.import_done', { name: result.collection_name }),
      t('collections.import_requests', { count: result.requests }),
    ];
    if (result.environment_name) {
      lines.push(t('collections.import_environment', { name: result.environment_name }));
    }
    if (result.warnings.length > 0) {
      lines.push(
        t('collections.import_warnings'),
        ...result.warnings.map(({ code, count }) => t(`collections.warning_${code}`, { count })),
      );
    }
    return lines.join('\n');
  }

  function finish(message: string, severity: 'success' | 'info' | 'error') {
    onClose();
    onDone();
    notify(message, severity);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const source = text.trim();
    setPending(true);
    setError(null);
    try {
      if (isCurl(source)) {
        const { spec, files_skipped } = await parseCurl(source).unwrap();
        dispatch(draftCreated(project.id, { spec, name: nameFromUrl(spec.url) }));
        onClose();
        onDone();
        if (files_skipped) notify(t('requests.curl_files', { count: files_skipped }), 'info');
        return;
      }
      const isLink = /^https?:\/\/\S+$/i.test(source);
      const result = await importDocument({
        projectId: project.id,
        ...(isLink ? { url: source } : { content: source }),
      }).unwrap();
      selectEnvironment(result);
      finish(describe(result), result.warnings.length > 0 ? 'info' : 'success');
    } catch (failure) {
      setError(errorText(t, failure));
      setPending(false);
    }
  }

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;
    setPending(true);
    const messages: string[] = [];
    let severity: 'success' | 'info' | 'error' = 'success';
    // One by one, so that collections keep the order of the files.
    for (const file of files) {
      try {
        const content = await file.text();
        const result = await importDocument({ projectId: project.id, content }).unwrap();
        selectEnvironment(result);
        messages.push(describe(result));
        if (result.warnings.length > 0 && severity === 'success') severity = 'info';
      } catch (failure) {
        messages.push(`${file.name}: ${errorText(t, failure)}`);
        severity = 'error';
      }
    }
    finish(messages.join('\n\n'), severity);
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={handleSubmit}>
        <DialogTitle>{t('collections.import')}</DialogTitle>
        <DialogContent>
          <Typography sx={{ mb: 2, color: 'text.secondary' }}>
            {t('collections.import_text')}
          </Typography>
          <TextField
            autoFocus
            fullWidth
            multiline
            minRows={5}
            maxRows={12}
            label={t('collections.import_field')}
            placeholder="curl https://api.example.com/orders"
            value={text}
            onChange={(event) => setText(event.target.value)}
            error={error !== null}
            helperText={error}
            slotProps={{
              htmlInput: { spellCheck: false, style: { fontFamily: monoFamily, fontSize: 13 } },
            }}
          />
          <input
            ref={fileInput}
            type="file"
            multiple
            accept=".json,.yaml,.yml"
            hidden
            aria-label={t('collections.import_files')}
            onChange={handleFiles}
          />
        </DialogContent>
        <DialogActions>
          <Button disabled={pending} onClick={() => fileInput.current?.click()} sx={{ mr: 'auto' }}>
            {t('collections.import_files')}
          </Button>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="contained" disabled={!text.trim() || pending}>
            {t('collections.import_short')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
