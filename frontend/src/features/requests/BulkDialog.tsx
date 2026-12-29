import { useRef, useState } from 'react';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import LinearProgress from '@mui/material/LinearProgress';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { useTranslation } from 'react-i18next';
import { useExecuteMutation } from '../../shared/api/api';
import { describeError, errorText } from '../../shared/api/errors';
import { copyText } from '../../shared/lib/clipboard';
import { formatDuration, formatSize } from '../../shared/lib/format';
import { monoFamily } from '../../shared/theme/themePrimitives';
import StatusCode from '../../shared/ui/StatusCode';
import { useNotify } from '../../shared/ui/useNotify';
import { useEnvironment } from '../environments/useEnvironment';
import { hideSecrets } from './report';
import type { RequestTab } from './workspaceSlice';

export const MAX_ADDRESSES = 100;
const PARALLEL = 5;

type Row = { url: string; status?: number; time?: number; size?: number; error?: string };

export const addresses = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, MAX_ADDRESSES);

/** The same request to several addresses, a few at a time. */
export default function BulkDialog({ tab, onClose }: { tab: RequestTab; onClose: () => void }) {
  const { t } = useTranslation();
  const { notify } = useNotify();
  const { selected } = useEnvironment();
  const [execute] = useExecuteMutation();
  const [text, setText] = useState(tab.draft.url);
  const [rows, setRows] = useState<Row[]>([]);
  const [running, setRunning] = useState(false);
  const stopped = useRef(false);

  async function send() {
    const urls = addresses(text);
    stopped.current = false;
    setRunning(true);
    setRows(urls.map((url) => ({ url })));
    const put = (index: number, row: Row) =>
      setRows((current) => current.map((item, i) => (i === index ? row : item)));
    let next = 0;
    const worker = async () => {
      while (next < urls.length && !stopped.current) {
        const index = next++;
        const url = urls[index];
        try {
          const result = await execute({
            project_id: tab.projectId,
            environment_id: selected?.id ?? null,
            collection_id: tab.collectionId,
            request_name: tab.name,
            spec: { ...tab.draft, url },
          }).unwrap();
          const failure = result.error;
          put(
            index,
            failure
              ? { url, error: describeError(t, failure.code, failure.names, failure.message) }
              : { url, status: result.status_code, time: result.duration_ms, size: result.size },
          );
        } catch (error) {
          put(index, { url, error: errorText(t, error) });
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    setRunning(false);
  }

  function close() {
    stopped.current = true;
    onClose();
  }

  async function copy() {
    const report = rows
      .map((row) =>
        [hideSecrets(row.url), row.status ?? row.error, row.time && formatDuration(row.time)]
          .filter(Boolean)
          .join(' | '),
      )
      .join('\n');
    try {
      await copyText(report);
      notify(t('common.copied'));
    } catch {
      notify(t('common.copy_failed'), 'error');
    }
  }

  const done = rows.filter((row) => row.status !== undefined || row.error !== undefined).length;

  return (
    <Dialog open fullWidth maxWidth="md" onClose={close} aria-labelledby="bulk-title">
      <DialogTitle id="bulk-title">{t('bulk.title')}</DialogTitle>
      <DialogContent>
        <TextField
          autoFocus
          fullWidth
          multiline
          minRows={4}
          maxRows={10}
          label={t('bulk.addresses')}
          helperText={t('bulk.hint', { max: MAX_ADDRESSES })}
          value={text}
          onChange={(event) => setText(event.target.value)}
          sx={{ mt: 1, '& textarea': { fontFamily: monoFamily, fontSize: 13 } }}
        />
        {running && (
          <LinearProgress
            variant="determinate"
            value={(done / Math.max(rows.length, 1)) * 100}
            aria-label={t('bulk.pending')}
            sx={{ mt: 2 }}
          />
        )}
        {rows.length > 0 && (
          <Table size="small" sx={{ mt: 2 }} aria-label={t('bulk.results')}>
            <TableHead>
              <TableRow>
                <TableCell>{t('requests.url')}</TableCell>
                <TableCell>{t('history.status')}</TableCell>
                <TableCell align="right">{t('history.duration')}</TableCell>
                <TableCell align="right">{t('history.size')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row, index) => (
                <TableRow key={index}>
                  <TableCell sx={{ fontFamily: monoFamily, overflowWrap: 'anywhere' }}>
                    {row.url}
                  </TableCell>
                  <TableCell sx={{ color: row.error ? 'error.main' : undefined }}>
                    {row.status === undefined ? row.error : <StatusCode code={row.status} />}
                  </TableCell>
                  <TableCell align="right">
                    {row.time === undefined ? '' : formatDuration(row.time)}
                  </TableCell>
                  <TableCell align="right">
                    {row.size === undefined ? '' : formatSize(row.size)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={close}>{t('common.close')}</Button>
        <Button onClick={() => void copy()} disabled={done === 0}>
          {t('bulk.copy')}
        </Button>
        {running ? (
          <Button variant="outlined" color="error" onClick={() => (stopped.current = true)}>
            {t('requests.stop')}
          </Button>
        ) : (
          <Button
            variant="contained"
            disabled={addresses(text).length === 0}
            onClick={() => void send()}
          >
            {t('requests.send')}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
