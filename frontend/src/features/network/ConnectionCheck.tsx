import CancelRoundedIcon from '@mui/icons-material/CancelRounded';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useCheckConnectionMutation } from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';
import { formatDuration } from '../../shared/lib/format';

type Props = { projectId: string; environmentId: string | null; url: string };

/** Walks the way to the server of an address: proxy, name, port, certificate. */
export default function ConnectionCheck({ projectId, environmentId, url }: Props) {
  const { t } = useTranslation();
  const [check, { data, error, isLoading }] = useCheckConnectionMutation();
  return (
    <Stack sx={{ gap: 1, alignItems: 'flex-start' }}>
      <Button
        size="small"
        variant="outlined"
        loading={isLoading}
        disabled={!url.trim()}
        onClick={() => void check({ project_id: projectId, environment_id: environmentId, url })}
      >
        {t('network.check')}
      </Button>
      <Box role="status">
        {error && <Typography variant="body2">{errorText(t, error)}</Typography>}
        {data?.map((step) => {
          const Icon = step.ok ? CheckCircleRoundedIcon : CancelRoundedIcon;
          return (
            <Stack key={step.name} direction="row" sx={{ gap: 1, py: 0.25 }}>
              <Icon
                titleAccess={t(step.ok ? 'network.step_ok' : 'network.step_failed')}
                color={step.ok ? 'success' : 'error'}
                sx={{ fontSize: 18 }}
              />
              <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                {[
                  `${t(`network.step_${step.name}`)}:`,
                  step.detail === 'invalid_url' ? t('errors.invalid_url') : step.detail,
                  step.duration_ms ? formatDuration(step.duration_ms) : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              </Typography>
            </Stack>
          );
        })}
      </Box>
    </Stack>
  );
}
