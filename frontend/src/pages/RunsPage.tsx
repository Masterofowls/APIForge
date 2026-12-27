import { useState, type ChangeEvent } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useEnvironment } from '../features/environments/useEnvironment';
import RunsTable from '../features/runs/RunsTable';
import SampleRunButton from '../features/runs/SampleRunButton';
import { useProject } from '../features/workspace/useProject';
import { useGetCollectionsQuery, useGetRunsQuery, useStartRunMutation } from '../shared/api/api';
import picture from '../assets/banners/run-dark.webp';
import Banner from '../shared/ui/Banner';
import Page from '../shared/ui/Page';
import Pager, { PAGE_SIZE } from '../shared/ui/Pager';
import QueryGate from '../shared/ui/QueryGate';
import { visuallyHidden } from '../shared/ui/tones';
import { useNotify } from '../shared/ui/useNotify';

const MAX_DATA_BYTES = 1_500_000;

export default function RunsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { notify, notifyError } = useNotify();
  const project = useProject();
  const { selected: environment } = useEnvironment();
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState('');
  const [data, setData] = useState<{ name: string; text: string } | null>(null);
  const runs = useGetRunsQuery(
    { projectId: project.id, limit: PAGE_SIZE, offset: page * PAGE_SIZE },
    { refetchOnMountOrArgChange: true },
  );
  const { data: collections = [] } = useGetCollectionsQuery(project.id);
  const runnable = collections.filter((item) => item.requests.length > 0);
  const collection = runnable.find((item) => item.id === picked) ?? runnable[0];
  const [startRun, { isLoading }] = useStartRunMutation();

  async function handleData(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // The same file can be chosen again after it was removed.
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_DATA_BYTES) notify(t('runs.data_too_large'), 'error');
    else setData({ name: file.name, text: await file.text() });
  }

  async function handleStart() {
    try {
      const run = await startRun({
        collectionId: collection.id,
        environment_id: environment?.id ?? null,
        ...(data && {
          data: data.text,
          data_format: data.name.toLowerCase().endsWith('.json') ? 'json' : 'csv',
        }),
      }).unwrap();
      await navigate(`/runs/${run.id}`, { viewTransition: true });
    } catch (error) {
      notifyError(error);
    }
  }

  return (
    <Page title={t('nav.runs')} actions={<SampleRunButton />}>
      <Stack
        component="section"
        aria-label={t('runs.start')}
        sx={{ mb: 3, gap: 1, p: 2, borderRadius: 1, bgcolor: 'background.paper' }}
      >
        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
          <TextField
            select
            size="small"
            disabled={!collection}
            value={collection?.id ?? ''}
            onChange={(event) => setPicked(event.target.value)}
            slotProps={{ htmlInput: { 'aria-label': t('runs.collection') } }}
            sx={{ minWidth: 220 }}
          >
            {runnable.map((item) => (
              <MenuItem key={item.id} value={item.id}>
                {item.name}
              </MenuItem>
            ))}
          </TextField>
          <Button
            variant="contained"
            disabled={!collection || isLoading}
            onClick={() => void handleStart()}
          >
            {t('runs.start_action')}
          </Button>
          <Button component="label" variant="outlined">
            {t('runs.data_choose')}
            <Box
              component="input"
              type="file"
              accept=".csv,.json,text/csv,application/json"
              onChange={(event: ChangeEvent<HTMLInputElement>) => void handleData(event)}
              sx={visuallyHidden}
            />
          </Button>
          {data && <Chip label={data.name} onDelete={() => setData(null)} />}
        </Stack>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {collection ? t('runs.rule') : t('errors.empty_collection')}
        </Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {t('runs.data_hint', { example: '{{id}}' })}
        </Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {t('samples.hint')}
        </Typography>
      </Stack>
      <QueryGate query={runs}>
        {({ items, total }) =>
          total === 0 ? (
            <Banner title={t('runs.empty_title')} text={t('runs.empty_text')} image={picture} />
          ) : (
            <>
              <RunsTable runs={items} />
              <Pager page={page} total={total} onChange={setPage} />
            </>
          )
        }
      </QueryGate>
    </Page>
  );
}
