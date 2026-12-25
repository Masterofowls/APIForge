import { useState, type DragEvent } from 'react';
import UploadFileRoundedIcon from '@mui/icons-material/UploadFileRounded';
import ButtonBase from '@mui/material/ButtonBase';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';

type Props = { disabled: boolean; onBrowse: () => void; onFiles: (files: File[]) => void };

export default function ImportZone({ disabled, onBrowse, onFiles }: Props) {
  const { t } = useTranslation();
  const [over, setOver] = useState(false);

  function handleDrop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    if (!disabled) onFiles(Array.from(event.dataTransfer.files));
  }

  return (
    <ButtonBase
      // FileDrop leaves drags over this attribute alone.
      data-drop-zone
      disabled={disabled}
      onClick={onBrowse}
      onDragOver={(event: DragEvent) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={handleDrop}
      sx={{
        width: '100%',
        flexDirection: 'column',
        gap: 0.5,
        py: 3,
        px: 2,
        border: '2px dashed',
        borderColor: over ? 'primary.main' : 'divider',
        borderRadius: 2,
        bgcolor: over ? 'action.hover' : 'transparent',
        '&:hover, &.Mui-focusVisible': { borderColor: 'primary.main' },
      }}
    >
      <UploadFileRoundedIcon color="primary" sx={{ fontSize: 32 }} />
      <Typography sx={{ fontWeight: 600 }}>{t('import.zone')}</Typography>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {t('import.formats')}
      </Typography>
    </ButtonBase>
  );
}
