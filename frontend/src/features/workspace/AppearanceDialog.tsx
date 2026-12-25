import { useState, type FormEvent } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormHelperText from '@mui/material/FormHelperText';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useUpdateCollectionMutation } from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';
import type { Collection, CollectionIcon } from '../../shared/api/types';
import { COLLECTION_COLORS, COLLECTION_ICONS, collectionColor } from './collectionStyle';

type Props = { collection: Collection; onClose: () => void };

const groupSx = { flexWrap: 'wrap', '& .MuiToggleButton-root': { width: 44, height: 44 } };

export default function AppearanceDialog({ collection, onClose }: Props) {
  const { t } = useTranslation();
  const [updateCollection, { isLoading }] = useUpdateCollectionMutation();
  const [color, setColor] = useState(collection.color);
  const [icon, setIcon] = useState(collection.icon);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    try {
      await updateCollection({ id: collection.id, color, icon }).unwrap();
      onClose();
    } catch (failure) {
      setError(errorText(t, failure));
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <form onSubmit={handleSubmit}>
        <DialogTitle>{t('collections.appearance')}</DialogTitle>
        <DialogContent sx={{ display: 'grid', gap: 1 }}>
          <Typography variant="body2" id="collection-color">
            {t('collections.color')}
          </Typography>
          <ToggleButtonGroup
            exclusive
            value={color}
            onChange={(_event, value: typeof color) => setColor(value)}
            aria-labelledby="collection-color"
            sx={groupSx}
          >
            {COLLECTION_COLORS.map((name) => (
              <ToggleButton key={name} value={name} aria-label={t(`collections.color_${name}`)}>
                <Box
                  sx={[
                    collectionColor(name),
                    { width: 18, height: 18, borderRadius: '50%', bgcolor: 'currentColor' },
                  ]}
                />
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          <Typography variant="body2" id="collection-icon" sx={{ mt: 1.5 }}>
            {t('collections.icon')}
          </Typography>
          <ToggleButtonGroup
            exclusive
            value={icon}
            onChange={(_event, value: typeof icon) => setIcon(value)}
            aria-labelledby="collection-icon"
            sx={groupSx}
          >
            {Object.entries(COLLECTION_ICONS).map(([name, Icon]) => (
              <ToggleButton
                key={name}
                value={name as CollectionIcon}
                aria-label={t(`collections.icon_${name}`)}
              >
                <Icon sx={[{ fontSize: 20 }, collectionColor(color)]} />
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          <Typography variant="body2" sx={{ mt: 1, color: 'text.secondary' }}>
            {t('collections.appearance_hint')}
          </Typography>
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
