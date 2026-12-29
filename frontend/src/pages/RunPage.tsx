import { useEffect, useState } from 'react';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useNavigate, useParams } from 'react-router';
import { useAppDispatch } from '../app/store';
import AssertionResults from '../features/requests/AssertionResults';
import { runReport } from '../features/runs/runReport';
import RunStatusChip from '../features/runs/RunStatusChip';
import { api, useCancelRunMutation, useDeleteRunMutation, useGetRunQuery } from '../shared/api/api';
import { describeError } from '../shared/api/errors';
import type { RunDetail, RunResult } from '../shared/api/types';
import { copyText } from '../shared/lib/clipboard';
import { formatDateTime, formatDuration } from '../shared/lib/format';
import { monoFamily } from '../shared/theme/themePrimitives';
import ConfirmDialog from '../shared/ui/ConfirmDialog';
import MethodLabel from '../shared/ui/MethodLabel';
import Page from '../shared/ui/Page';
import StatusCode from '../shared/ui/StatusCode';
import QueryGate from '../shared/ui/QueryGate';
import { statusTone, toneColor } from '../shared/ui/tones';
import { useNotify } from '../shared/ui/useNotify';

const POLL_INTERVAL = 600;

export default function RunPage() {
  const { t } = useTranslation();
  const { runId = '' } = useParams();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { notify, notifyError } = useNotify();
  const [deleting, setDeleting] = useState(false);
  const known = api.endpoints.getRun.useQueryState(runId);
  const query = useGetRunQuery(runId, {
    pollingInterval: known.data?.status === 'running' ? POLL_INTERVAL : 0,
    refetchOnMountOrArgChange: true,
  });
  const [cancelRun, { isLoading: cancelling }] = useCancelRunMutation();
  const [deleteRun] = useDeleteRunMutation();
  const run = query.data;
  const status = run?.status;

  async function copyErrors({ results }: RunDetail) {
    try {
      await copyText(runReport(results));
      notify(t('common.copied'));
    } catch {
      notify(t('common.copy_failed'), 'error');
    }
  }

  useEffect(() => {
    if (status && status !== 'running') {
      dispatch(api.util.invalidateTags(['Dashboard', 'History', { type: 'Run', id: 'LIST' }]));
    }
  }, [status, dispatch]);

  return (
    <Page
      title={run?.collection_name ?? t('nav.runs')}
      actions={
        <>
          <Button component={RouterLink} to="/runs" viewTransition>
            {t('dashboard.all_runs')}
          </Button>
          {status === 'running' && (
            <Button
              variant="outlined"
              color="error"
              disabled={cancelling}
              onClick={() => cancelRun(runId).unwrap().catch(notifyError)}
            >
              {t('runs.cancel')}
            </Button>
          )}
          {run && run.failed > 0 && (
            <Button onClick={() => void copyErrors(run)}>{t('response.copy_errors')}</Button>
          )}
          {status && status !== 'running' && (
            <Button color="error" onClick={() => setDeleting(true)}>
              {t('runs.delete')}
            </Button>
          )}
        </>
      }
    >
      <QueryGate query={query}>
        {(data) => (
          <Stack sx={{ gap: 2 }}>
            <Stack
              direction="row"
              role="status"
              sx={{ gap: 2, flexWrap: 'wrap', alignItems: 'center' }}
            >
              <RunStatusChip status={data.status} />
              <span>{t('runs.progress_value', { passed: data.passed, total: data.total })}</span>
              <span>{data.environment_name ?? t('environments.none')}</span>
              {data.status !== 'running' && <span>{formatDuration(data.duration_ms)}</span>}
              <Box component="span" sx={{ color: 'text.secondary' }}>
                {formatDateTime(data.started_at)}
              </Box>
            </Stack>
            {data.status === 'running' && (
              <LinearProgress
                variant="determinate"
                aria-label={t('runs.status_running')}
                value={(data.results.length / Math.max(data.total, 1)) * 100}
              />
            )}
            {data.results.length === 0 && data.status === 'running' && (
              <Typography>{t('runs.waiting')}</Typography>
            )}
            <div>
              {data.results.map((result) => (
                <ResultRow key={result.id} result={result} />
              ))}
            </div>
          </Stack>
        )}
      </QueryGate>
      {deleting && run && (
        <ConfirmDialog
          title={t('runs.delete')}
          text={t('runs.delete_text', { name: run.collection_name })}
          confirmLabel={t('common.delete')}
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            await deleteRun(run.id).unwrap();
            await navigate('/runs', { viewTransition: true });
          }}
        />
      )}
    </Page>
  );
}

function ResultRow({ result }: { result: RunResult }) {
  const { t } = useTranslation();
  return (
    <Accordion defaultExpanded={!result.passed}>
      <AccordionSummary expandIcon={<ExpandMoreRoundedIcon />}>
        <Stack
          direction="row"
          sx={{ gap: 1.5, flexWrap: 'wrap', alignItems: 'center', width: '100%', pr: 1 }}
        >
          <Box
            component="span"
            sx={{
              fontWeight: 600,
              minWidth: 72,
              color: result.passed ? 'success.main' : 'error.main',
            }}
          >
            {t(result.passed ? 'runs.result_passed' : 'runs.result_failed')}
          </Box>
          <MethodLabel method={result.method} aligned />
          <Box component="span" sx={{ mr: 'auto', overflowWrap: 'anywhere' }}>
            {result.request_name}
          </Box>
          {result.iteration !== null && (
            <Box component="span" sx={{ color: 'text.secondary' }}>
              {t('runs.iteration', { number: result.iteration })}
            </Box>
          )}
          {result.status_code !== null && (
            <Box
              component="span"
              sx={{ fontFamily: monoFamily, color: toneColor(statusTone(result.status_code)) }}
            >
              <StatusCode code={result.status_code} grpc={result.method === 'GRPC'} />
            </Box>
          )}
          <Box component="span" sx={{ color: 'text.secondary' }}>
            {formatDuration(result.duration_ms)}
          </Box>
        </Stack>
      </AccordionSummary>
      <AccordionDetails>
        <Typography sx={{ mb: 1, fontFamily: monoFamily, fontSize: 13, overflowWrap: 'anywhere' }}>
          {result.url}
        </Typography>
        {result.error && (
          <Alert severity="error">
            {describeError(t, result.error.code, result.error.names, result.error.message)}
          </Alert>
        )}
        {!result.error && result.assertions.length === 0 && (
          <Typography variant="body2">{t('runs.no_checks')}</Typography>
        )}
        <AssertionResults results={result.assertions} />
      </AccordionDetails>
    </Accordion>
  );
}
