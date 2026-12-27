import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import type { Capture, CaptureSource } from '../../shared/api/types';
import { useEnvironment } from '../environments/useEnvironment';

const SOURCES: CaptureSource[] = ['json_path', 'header', 'cookie', 'status', 'body'];
const needsPath = (source: CaptureSource) => source !== 'status' && source !== 'body';

type Props = { captures: Capture[]; onChange: (captures: Capture[]) => void };

export default function CapturesEditor({ captures, onChange }: Props) {
  const { t } = useTranslation();
  const { selected } = useEnvironment();
  const update = (index: number, changes: Partial<Capture>) =>
    onChange(captures.map((item, i) => (i === index ? { ...item, ...changes } : item)));

  return (
    <Stack sx={{ gap: 1.5, alignItems: 'flex-start' }}>
      {captures.length === 0 && (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {t('captures.empty')}
        </Typography>
      )}
      {captures.length > 0 && !selected && (
        <Alert severity="warning">{t('captures.no_environment')}</Alert>
      )}
      {captures.map((capture, index) => (
        <Stack
          key={index}
          direction="row"
          sx={{
            width: '100%',
            gap: 1,
            flexWrap: 'wrap',
            alignItems: 'center',
            opacity: capture.enabled ? 1 : 0.55,
          }}
        >
          <Checkbox
            size="small"
            checked={capture.enabled}
            onChange={(event) => update(index, { enabled: event.target.checked })}
            slotProps={{ input: { 'aria-label': t('captures.enable', { row: index + 1 }) } }}
          />
          <TextField
            size="small"
            value={capture.variable}
            placeholder={t('captures.variable')}
            onChange={(event) => update(index, { variable: event.target.value })}
            slotProps={{ htmlInput: { 'aria-label': t('captures.variable'), spellCheck: false } }}
            sx={{ flex: '1 1 140px' }}
          />
          <TextField
            select
            size="small"
            value={capture.source}
            onChange={(event) =>
              update(index, { source: event.target.value as CaptureSource, path: '' })
            }
            slotProps={{ htmlInput: { 'aria-label': t('captures.source') } }}
            sx={{ width: 170 }}
          >
            {SOURCES.map((source) => (
              <MenuItem key={source} value={source}>
                {t(`captures.source_${source}`)}
              </MenuItem>
            ))}
          </TextField>
          {needsPath(capture.source) && (
            <TextField
              size="small"
              value={capture.path}
              placeholder={t(`captures.path_${capture.source}`)}
              onChange={(event) => update(index, { path: event.target.value })}
              slotProps={{ htmlInput: { 'aria-label': t('captures.path'), spellCheck: false } }}
              sx={{ flex: '1 1 160px' }}
            />
          )}
          <IconButton
            size="small"
            aria-label={t('captures.delete', { row: index + 1 })}
            onClick={() => onChange(captures.filter((_, i) => i !== index))}
            sx={{ ml: 'auto' }}
          >
            <DeleteOutlineRoundedIcon sx={{ fontSize: 18 }} />
          </IconButton>
        </Stack>
      ))}
      <Button
        size="small"
        variant="outlined"
        startIcon={<AddRoundedIcon />}
        onClick={() =>
          onChange([...captures, { variable: '', source: 'json_path', path: '', enabled: true }])
        }
      >
        {t('captures.add')}
      </Button>
    </Stack>
  );
}
