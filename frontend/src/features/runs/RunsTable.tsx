import Link from '@mui/material/Link';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router';
import type { RunSummary } from '../../shared/api/types';
import { formatDateTime, formatDuration } from '../../shared/lib/format';
import RunStatusChip from './RunStatusChip';

export default function RunsTable({ runs }: { runs: RunSummary[] }) {
  const { t } = useTranslation();
  return (
    <TableContainer>
      <Table size="small" sx={{ minWidth: 640 }}>
        <TableHead>
          <TableRow>
            <TableCell>{t('runs.collection')}</TableCell>
            <TableCell>{t('runs.status')}</TableCell>
            <TableCell>{t('runs.progress')}</TableCell>
            <TableCell>{t('environments.label')}</TableCell>
            <TableCell align="right">{t('runs.duration')}</TableCell>
            <TableCell>{t('runs.started')}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {runs.map((run) => (
            <TableRow key={run.id} hover>
              <TableCell>
                <Link component={RouterLink} to={`/runs/${run.id}`} viewTransition>
                  {run.collection_name}
                </Link>
              </TableCell>
              <TableCell>
                <RunStatusChip status={run.status} />
              </TableCell>
              <TableCell>
                {t('runs.progress_value', { passed: run.passed, total: run.total })}
              </TableCell>
              <TableCell>{run.environment_name ?? t('environments.none')}</TableCell>
              <TableCell align="right">
                {run.status === 'running' ? '…' : formatDuration(run.duration_ms)}
              </TableCell>
              <TableCell>{formatDateTime(run.started_at)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
