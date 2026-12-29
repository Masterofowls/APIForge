import { useDeferredValue, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useAppDispatch } from '../app/store';
import { useCopyCurl } from '../features/requests/useCopyCurl';
import { draftCreated } from '../features/requests/workspaceSlice';
import { useProject } from '../features/workspace/useProject';
import {
  useClearHistoryMutation,
  useGetHistoryQuery,
  useLazyGetHistoryEntryQuery,
} from '../shared/api/api';
import type { HistoryItem } from '../shared/api/types';
import { formatDateTime, formatDuration, formatSize } from '../shared/lib/format';
import { monoFamily } from '../shared/theme/themePrimitives';
import ConfirmDialog from '../shared/ui/ConfirmDialog';
import EmptyState from '../shared/ui/EmptyState';
import StatusCode from '../shared/ui/StatusCode';
import MethodLabel from '../shared/ui/MethodLabel';
import Page from '../shared/ui/Page';
import Pager, { PAGE_SIZE } from '../shared/ui/Pager';
import QueryGate from '../shared/ui/QueryGate';
import { statusTone, toneColor } from '../shared/ui/tones';
import { useContextMenu } from '../shared/ui/useContextMenu';
import { useNotify } from '../shared/ui/useNotify';

export default function HistoryPage() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { notify, notifyError } = useNotify();
  const project = useProject();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [clearing, setClearing] = useState(false);
  const [picked, setPicked] = useState<HistoryItem[]>([]);
  const { openMenu, menu } = useContextMenu();
  const copyCurl = useCopyCurl();
  const deferredSearch = useDeferredValue(search.trim());
  const query = useGetHistoryQuery(
    {
      projectId: project.id,
      search: deferredSearch,
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
    },
    { refetchOnMountOrArgChange: true },
  );
  const [loadEntry] = useLazyGetHistoryEntryQuery();
  const [clearHistory] = useClearHistoryMutation();

  async function handleOpen(item: HistoryItem) {
    try {
      const entry = await loadEntry(item.id).unwrap();
      dispatch(draftCreated(project.id, { name: entry.request_name, spec: entry.spec }));
      if (entry.body_omitted) notify(t('history.body_omitted'), 'info');
      await navigate('/requests', { viewTransition: true });
    } catch (error) {
      notifyError(error);
    }
  }

  const isPicked = (item: HistoryItem) => picked.some(({ id }) => id === item.id);

  /** Two answers are compared, so a third one replaces the one chosen first. */
  function togglePicked(item: HistoryItem) {
    setPicked((current) =>
      current.some(({ id }) => id === item.id)
        ? current.filter(({ id }) => id !== item.id)
        : [...current.slice(-1), item],
    );
  }

  function handleCompare() {
    const [left, right] = picked.toSorted((a, b) => a.created_at.localeCompare(b.created_at));
    void navigate(`/history/compare?left=${left.id}&right=${right.id}`, { viewTransition: true });
  }

  async function handleCopy(item: HistoryItem) {
    try {
      const { spec } = await loadEntry(item.id).unwrap();
      await copyCurl(spec, null);
    } catch (error) {
      notifyError(error);
    }
  }

  return (
    <Page
      title={t('nav.history')}
      actions={
        <>
          <TextField
            size="small"
            type="search"
            value={search}
            placeholder={t('history.search')}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(0);
            }}
            slotProps={{ htmlInput: { 'aria-label': t('history.search'), maxLength: 200 } }}
            sx={{ width: 260 }}
          />
          <Button variant="outlined" disabled={picked.length !== 2} onClick={handleCompare}>
            {t('history.compare')}
          </Button>
          <Button color="error" disabled={!query.data?.total} onClick={() => setClearing(true)}>
            {t('common.clear')}
          </Button>
        </>
      }
    >
      <QueryGate query={query}>
        {({ items, total }) => {
          if (total === 0) {
            return deferredSearch ? (
              <EmptyState title={t('history.nothing_found')} />
            ) : (
              <EmptyState title={t('history.empty_title')} text={t('history.empty_text')} />
            );
          }
          return (
            <>
              <TableContainer>
                <Table size="small" sx={{ minWidth: 720, tableLayout: 'fixed' }}>
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ width: 56 }} aria-label={t('history.pick')} />
                      <TableCell sx={{ width: 230 }}>{t('history.time')}</TableCell>
                      <TableCell>{t('history.request')}</TableCell>
                      <TableCell sx={{ width: 90 }}>{t('history.status')}</TableCell>
                      <TableCell align="right" sx={{ width: 120 }}>
                        {t('history.duration')}
                      </TableCell>
                      <TableCell align="right" sx={{ width: 100 }}>
                        {t('history.size')}
                      </TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {items.map((item) => (
                      <TableRow
                        key={item.id}
                        hover
                        selected={isPicked(item)}
                        onContextMenu={(event) =>
                          openMenu(event, `${t('common.actions')}: ${item.method} ${item.url}`, [
                            { label: t('common.open'), onSelect: () => void handleOpen(item) },
                            {
                              label: t(isPicked(item) ? 'history.unpick' : 'history.pick'),
                              onSelect: () => togglePicked(item),
                            },
                            {
                              label: t('requests.copy_curl'),
                              onSelect: () => void handleCopy(item),
                            },
                          ])
                        }
                      >
                        <TableCell>
                          <Checkbox
                            size="small"
                            checked={isPicked(item)}
                            onChange={() => togglePicked(item)}
                            slotProps={{
                              input: {
                                'aria-label': t('history.pick_item', {
                                  name: `${item.method} ${item.url}, ${formatDateTime(item.created_at)}`,
                                }),
                              },
                            }}
                          />
                        </TableCell>
                        <TableCell>{formatDateTime(item.created_at)}</TableCell>
                        <TableCell>
                          <Stack direction="row" sx={{ gap: 1, alignItems: 'baseline' }}>
                            <MethodLabel method={item.method} aligned />
                            <Box sx={{ minWidth: 0 }}>
                              <Link
                                component="button"
                                type="button"
                                title={item.url}
                                aria-label={t('history.open', {
                                  name: `${item.method} ${item.url}`,
                                })}
                                onClick={() => void handleOpen(item)}
                                sx={{
                                  display: 'block',
                                  maxWidth: '100%',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                  fontFamily: monoFamily,
                                  fontSize: 13,
                                }}
                              >
                                {item.url}
                              </Link>
                              {(item.request_name || item.source === 'run') && (
                                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                                  {[
                                    item.source === 'run' && t('history.from_run'),
                                    item.request_name,
                                  ]
                                    .filter(Boolean)
                                    .join(': ')}
                                </Typography>
                              )}
                            </Box>
                          </Stack>
                        </TableCell>
                        <TableCell
                          sx={{
                            fontFamily: monoFamily,
                            color: toneColor(statusTone(item.status_code)),
                          }}
                        >
                          {item.status_code === null ? (
                            t('runs.result_failed')
                          ) : (
                            <StatusCode code={item.status_code} grpc={item.method === 'GRPC'} />
                          )}
                        </TableCell>
                        <TableCell align="right">{formatDuration(item.duration_ms)}</TableCell>
                        <TableCell align="right">{formatSize(item.size)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
              <Pager page={page} total={total} onChange={setPage} />
            </>
          );
        }}
      </QueryGate>
      {menu}
      {clearing && (
        <ConfirmDialog
          title={t('history.clear')}
          text={t('history.clear_text')}
          confirmLabel={t('common.clear')}
          onClose={() => setClearing(false)}
          onConfirm={async () => {
            await clearHistory(project.id).unwrap();
            setPicked([]);
          }}
        />
      )}
    </Page>
  );
}
