import Dialog from '@mui/material/Dialog';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { useTranslation } from 'react-i18next';
import GitHubSettings from './GitHubSettings';

type Props = { signIn: boolean; onClose: () => void };

export default function GitHubDialog({ signIn, onClose }: Props) {
  const { t } = useTranslation();
  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onClose} aria-labelledby="github-title">
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', p: 2 }}>
        <Typography id="github-title" component="h2" variant="h6">
          GitHub
        </Typography>
        <IconButton size="small" aria-label={t('common.close')} onClick={onClose}>
          <CloseRoundedIcon fontSize="small" />
        </IconButton>
      </Stack>
      <Stack sx={{ gap: 2, px: 3, pb: 3 }}>
        <GitHubSettings signIn={signIn} />
      </Stack>
    </Dialog>
  );
}
