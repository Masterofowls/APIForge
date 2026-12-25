import { lazy, Suspense, type ReactNode } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { useGetHistoryEntryQuery } from '../shared/api/api';
import type { HistoryDetail, StoredResponse } from '../shared/api/types';
import { formatDateTime, formatDuration, formatSize } from '../shared/lib/format';
import { formatJson } from '../shared/lib/json';
import { monoFamily } from '../shared/theme/themePrimitives';
import Page from '../shared/ui/Page';
import QueryGate from '../shared/ui/QueryGate';
import { statusTone, toneColor } from '../shared/ui/tones';

const DiffView = lazy(() => import('../shared/ui/DiffView'));

export default function ComparePage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const left = useGetHistoryEntryQuery(params.get('left') ?? '');
  const right = useGetHistoryEntryQuery(params.get('right') ?? '');
  return (
    <Page
      title={t('compare.title')}
      actions={
        <Button component={Link} to="/history" viewTransition>
          {t('nav.history')}
        </Button>
      }
    >
      <QueryGate query={left}>
        {(before) => (
          <QueryGate query={right}>
            {(after) => <Comparison before={before} after={after} />}
          </QueryGate>
        )}
      </QueryGate>
    </Page>
  );
}

function headerRows(before: StoredResponse, after: StoredResponse) {
  const collect = ({ headers }: StoredResponse) => {
    const values = new Map<string, string>();
    for (const [name, value] of headers) {
      const key = name.toLowerCase();
      const known = values.get(key);
      values.set(key, known === undefined ? value : `${known}, ${value}`);
    }
    return values;
  };
  const left = collect(before);
  const right = collect(after);
  return [...new Set([...left.keys(), ...right.keys()])]
    .filter((name) => left.get(name) !== right.get(name))
    .sort()
    .map((name) => ({ name, left: left.get(name), right: right.get(name) }));
}

function Comparison({ before, after }: { before: HistoryDetail; after: HistoryDetail }) {
  const { t } = useTranslation();
  const narrow = useMediaQuery('(max-width: 899px)');
  const status = (item: HistoryDetail) => (
    <Box component="span" sx={{ color: toneColor(statusTone(item.status_code)), fontWeight: 600 }}>
      {item.status_code ?? t('runs.result_failed')}
    </Box>
  );
  const rows: { label: string; value: (item: HistoryDetail) => ReactNode }[] = [
    { label: t('history.request'), value: (item) => `${item.method} ${item.url}` },
    { label: t('history.status'), value: status },
    { label: t('history.duration'), value: (item) => formatDuration(item.duration_ms) },
    { label: t('history.size'), value: (item) => formatSize(item.size) },
  ];
  const headers =
    before.response && after.response ? headerRows(before.response, after.response) : [];

  return (
    <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <TableContainer>
        <Table size="small" sx={{ minWidth: 560, tableLayout: 'fixed' }}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ width: 160 }} aria-label={t('compare.property')} />
              <TableCell>{formatDateTime(before.created_at)}</TableCell>
              <TableCell>{formatDateTime(after.created_at)}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map(({ label, value }) => (
              <TableRow key={label}>
                <TableCell component="th" scope="row">
                  {label}
                </TableCell>
                <TableCell sx={valueSx}>{value(before)}</TableCell>
                <TableCell sx={valueSx}>{value(after)}</TableCell>
              </TableRow>
            ))}
            {headers.map(({ name, left, right }) => (
              <TableRow key={name}>
                <TableCell component="th" scope="row" sx={valueSx}>
                  {name}
                </TableCell>
                <TableCell sx={valueSx}>{left ?? '—'}</TableCell>
                <TableCell sx={valueSx}>{right ?? '—'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <BodyComparison before={before} after={after} unified={narrow} />
    </Box>
  );
}

type BodyProps = { before: HistoryDetail; after: HistoryDetail; unified: boolean };

function BodyComparison({ before, after, unified }: BodyProps) {
  const { t } = useTranslation();
  if (!before.response || !after.response) {
    return <Alert severity="info">{t('compare.no_body')}</Alert>;
  }
  const left = formatJson(before.response.body);
  const right = formatJson(after.response.body);
  const isJson = left !== null && right !== null;
  const same = before.response.body === after.response.body;
  return (
    <Box component="section" aria-labelledby="compare-body">
      <Typography id="compare-body" component="h2" variant="h6" sx={{ mb: 1 }}>
        {t('response.body')}
      </Typography>
      {(before.response.truncated || after.response.truncated) && (
        <Alert severity="info" sx={{ mb: 1 }}>
          {t('compare.truncated')}
        </Alert>
      )}
      {same ? (
        <Typography>{t('compare.same_body')}</Typography>
      ) : (
        <Suspense fallback={null}>
          <DiffView
            left={isJson ? left : before.response.body}
            right={isJson ? right : after.response.body}
            leftLabel={t('compare.body_of', { time: formatDateTime(before.created_at) })}
            rightLabel={t('compare.body_of', { time: formatDateTime(after.created_at) })}
            isJson={isJson}
            unified={unified}
          />
        </Suspense>
      )}
    </Box>
  );
}

const valueSx = { fontFamily: monoFamily, fontSize: 13, overflowWrap: 'anywhere' };
