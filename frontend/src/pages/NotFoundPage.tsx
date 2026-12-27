import Button from '@mui/material/Button';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router';
import Page from '../shared/ui/Page';

export default function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <Page title={t('app.not_found')}>
      <Button variant="contained" component={RouterLink} to="/" viewTransition>
        {t('app.to_dashboard')}
      </Button>
    </Page>
  );
}
