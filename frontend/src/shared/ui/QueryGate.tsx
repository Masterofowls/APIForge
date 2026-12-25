import type { ReactNode } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Stack from '@mui/material/Stack';
import { useTranslation } from 'react-i18next';
import { errorText } from '../api/errors';
import { lateSx } from './motion';

type Props<T> = {
  query: { data?: T; error?: unknown; refetch: () => unknown };
  children: (data: T) => ReactNode;
};

/** Shows loading and error states until the first data arrives. */
export default function QueryGate<T>({ query, children }: Props<T>) {
  const { t } = useTranslation();
  if (query.data !== undefined) return children(query.data);
  if (query.error) {
    return (
      <Alert
        severity="error"
        action={<Button onClick={() => query.refetch()}>{t('common.retry')}</Button>}
      >
        {errorText(t, query.error)}
      </Alert>
    );
  }
  return (
    // A quick answer must not flash a spinner.
    <Stack sx={[{ py: 6, alignItems: 'center' }, lateSx]}>
      <CircularProgress size={28} aria-label={t('common.loading')} />
    </Stack>
  );
}
