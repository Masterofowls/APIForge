import type { ReactNode } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import { useTranslation } from 'react-i18next';
import { errorText } from '../api/errors';
import Skeletons, { type SkeletonShape } from './Skeletons';

type Props<T> = {
  query: { data?: T; error?: unknown; refetch: () => unknown };
  children: (data: T) => ReactNode;
  skeleton?: SkeletonShape;
};

/** Shows loading and error states until the first data arrives. */
export default function QueryGate<T>({ query, children, skeleton }: Props<T>) {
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
  return <Skeletons shape={skeleton} />;
}
