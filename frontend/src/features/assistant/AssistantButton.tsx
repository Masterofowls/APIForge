import ForumRoundedIcon from '@mui/icons-material/ForumRounded';
import IconButton from '@mui/material/IconButton';
import { useTranslation } from 'react-i18next';
import { setOverlays } from '../../shared/ui/overlays';

export default function AssistantButton() {
  const { t } = useTranslation();
  return (
    <IconButton
      size="small"
      aria-label={t('assistant.title')}
      title={t('assistant.title')}
      onClick={() => setOverlays({ assistant: true })}
    >
      <ForumRoundedIcon />
    </IconButton>
  );
}
