import { useEffect } from 'react';
import Button from '@mui/material/Button';
import { useTranslation } from 'react-i18next';
import { useRouteError } from 'react-router';
import EmptyState from '../shared/ui/EmptyState';

export default function RouteError() {
  const { t } = useTranslation();
  const error = useRouteError();
  useEffect(() => console.error('[route] render failed', error), [error]);
  return (
    <EmptyState title={t('app.crashed')} text={t('app.crashed_hint')}>
      <Button variant="contained" onClick={() => window.location.reload()}>
        {t('app.reload')}
      </Button>
    </EmptyState>
  );
}
