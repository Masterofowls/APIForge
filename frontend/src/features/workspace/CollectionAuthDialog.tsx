import { useState, type FormEvent } from 'react';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormHelperText from '@mui/material/FormHelperText';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useUpdateCollectionMutation } from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';
import type { Collection } from '../../shared/api/types';
import { useNotify } from '../../shared/ui/useNotify';
import AuthEditor from '../requests/AuthEditor';
import { emptyAuth } from '../requests/spec';

type Props = { collection: Collection; onClose: () => void };

export default function CollectionAuthDialog({ collection, onClose }: Props) {
  const { t } = useTranslation();
  const { notify } = useNotify();
  const [updateCollection, { isLoading }] = useUpdateCollectionMutation();
  const [auth, setAuth] = useState(collection.auth ?? emptyAuth('none'));
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    try {
      await updateCollection({ id: collection.id, auth }).unwrap();
      notify(t('common.saved'));
      onClose();
    } catch (failure) {
      setError(errorText(t, failure));
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <form onSubmit={handleSubmit}>
        <DialogTitle>{t('collections.auth_title', { name: collection.name })}</DialogTitle>
        <DialogContent>
          <Typography sx={{ mb: 2, color: 'text.secondary' }}>
            {t('collections.auth_text')}
          </Typography>
          <AuthEditor auth={auth} onChange={setAuth} />
          {error && (
            <FormHelperText error role="alert">
              {error}
            </FormHelperText>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="contained" disabled={isLoading}>
            {t('common.save')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
