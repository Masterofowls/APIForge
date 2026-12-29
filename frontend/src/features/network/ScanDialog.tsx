import { useState, type FormEvent } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useScanNetworkMutation } from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';
import { copyText } from '../../shared/lib/clipboard';
import { monoFamily } from '../../shared/theme/themePrimitives';
import StatusCode from '../../shared/ui/StatusCode';
import { useNotify } from '../../shared/ui/useNotify';

export const COMMON_PORTS =
  '80,443,3000,3001,4000,4200,5000,5173,5432,6379,8000,8080,8081,8443,8888,9000,27017';

export default function ScanDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const { notify } = useNotify();
  const [target, setTarget] = useState('localhost');
  const [ports, setPorts] = useState(COMMON_PORTS);
  const [scan, { data, error, isLoading }] = useScanNetworkMutation();

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void scan({ target: target.trim(), ports });
  }

  const address = (item: { scheme: string | null; host: string; port: number }) => {
    const host = item.host.includes(':') ? `[${item.host}]` : item.host;
    return item.scheme ? `${item.scheme}://${host}:${item.port}` : `${host}:${item.port}`;
  };

  async function copy(text: string) {
    try {
      await copyText(text);
      notify(t('common.copied'));
    } catch {
      notify(t('common.copy_failed'), 'error');
    }
  }

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose} aria-labelledby="scan-title">
      <DialogTitle id="scan-title">{t('scan.title')}</DialogTitle>
      <DialogContent>
        <Stack component="form" id="scan-form" onSubmit={handleSubmit} sx={{ gap: 2, pt: 1 }}>
          <TextField
            autoFocus
            size="small"
            label={t('scan.target')}
            helperText={t('scan.target_hint')}
            value={target}
            onChange={(event) => setTarget(event.target.value)}
          />
          <TextField
            size="small"
            label={t('scan.ports')}
            value={ports}
            onChange={(event) => setPorts(event.target.value)}
          />
        </Stack>
        {isLoading && <LinearProgress aria-label={t('scan.pending')} sx={{ mt: 2 }} />}
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {errorText(t, error)}
          </Alert>
        )}
        {data && !isLoading && data.length === 0 && (
          <Typography role="status" sx={{ mt: 2 }}>
            {t('scan.nothing')}
          </Typography>
        )}
        {data && !isLoading && data.length > 0 && (
          <Table size="small" sx={{ mt: 2 }} aria-label={t('scan.found')}>
            <TableHead>
              <TableRow>
                <TableCell>{t('scan.address')}</TableCell>
                <TableCell>{t('history.status')}</TableCell>
                <TableCell>{t('scan.server')}</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {data.map((item) => (
                <TableRow key={`${item.host} ${item.port}`}>
                  <TableCell sx={{ fontFamily: monoFamily }}>{address(item)}</TableCell>
                  <TableCell>
                    {item.status === null ? t('scan.open') : <StatusCode code={item.status} />}
                  </TableCell>
                  <TableCell>{item.server}</TableCell>
                  <TableCell align="right">
                    <Button size="small" onClick={() => void copy(address(item))}>
                      {t('common.copy')}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.close')}</Button>
        <Button type="submit" form="scan-form" variant="contained" disabled={isLoading}>
          {t('scan.start')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
