import Chip from '@mui/material/Chip';
import { useTranslation } from 'react-i18next';
import type { RunStatus } from '../../shared/api/types';

const COLORS: Record<RunStatus, 'default' | 'success' | 'error'> = {
  running: 'default',
  passed: 'success',
  failed: 'error',
  cancelled: 'default',
  interrupted: 'default',
};

export default function RunStatusChip({ status }: { status: RunStatus }) {
  const { t } = useTranslation();
  return <Chip size="small" color={COLORS[status]} label={t(`runs.status_${status}`)} />;
}
