import { useState } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import {
  useGetRepositoriesQuery,
  useGetRepositoryFilesQuery,
  useReadRepositoryFileMutation,
} from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';

/** A repository, then a file in it; `onPick` gets the text of the file. */
export default function RepositoryPicker({ onPick }: { onPick: (content: string) => void }) {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const [repository, setRepository] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const repositories = useGetRepositoriesQuery(page, { skip: repository !== null });
  const files = useGetRepositoryFilesQuery(repository ?? '', { skip: repository === null });
  const [read, reading] = useReadRepositoryFileMutation();

  const query = repository === null ? repositories : files;
  const names =
    repository === null
      ? (repositories.currentData?.items ?? []).map((item) => ({
          value: item.full_name,
          note: item.private ? t('github.private') : undefined,
        }))
      : (files.currentData?.items ?? []).map((path) => ({ value: path, note: undefined }));
  const shown = names.filter((item) =>
    item.value.toLocaleLowerCase().includes(filter.toLocaleLowerCase()),
  );
  const failure = query.error ?? reading.error;

  async function choose(value: string) {
    setFilter('');
    if (repository === null) {
      setRepository(value);
      return;
    }
    const result = await read({ repository, path: value });
    if (result.data) onPick(result.data.content);
  }

  return (
    <Stack sx={{ gap: 1 }}>
      {repository !== null && (
        <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
          <Typography sx={{ mr: 'auto', overflowWrap: 'anywhere' }}>{repository}</Typography>
          <Button size="small" onClick={() => setRepository(null)}>
            {t('github.other_repository')}
          </Button>
        </Stack>
      )}
      <TextField
        size="small"
        label={repository === null ? t('github.find_repository') : t('github.find_file')}
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      {failure ? <Alert severity="error">{errorText(t, failure)}</Alert> : null}
      {query.isFetching || reading.isLoading ? (
        <CircularProgress size={24} aria-label={t('github.loading')} />
      ) : (
        <List dense sx={{ maxHeight: 'min(280px, 35vh)', overflowY: 'auto' }}>
          {shown.map((item) => (
            <ListItemButton key={item.value} onClick={() => void choose(item.value)}>
              <ListItemText primary={item.value} secondary={item.note} />
            </ListItemButton>
          ))}
          {shown.length === 0 && !failure && (
            <Typography variant="body2" sx={{ color: 'text.secondary', px: 2 }}>
              {t('github.nothing')}
            </Typography>
          )}
        </List>
      )}
      {repository === null && (page > 1 || repositories.currentData?.next_page) && (
        <Stack direction="row" sx={{ gap: 1 }}>
          <Button size="small" disabled={page === 1} onClick={() => setPage(page - 1)}>
            {t('import.back')}
          </Button>
          <Button
            size="small"
            disabled={!repositories.currentData?.next_page}
            onClick={() => setPage(page + 1)}
          >
            {t('import.next')}
          </Button>
        </Stack>
      )}
      {files.currentData?.truncated && repository !== null && (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {t('github.truncated')}
        </Typography>
      )}
    </Stack>
  );
}
