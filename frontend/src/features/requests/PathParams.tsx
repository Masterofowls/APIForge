import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import type { KeyValue } from '../../shared/api/types';
import { monoFamily } from '../../shared/theme/themePrimitives';
import SuggestInput from '../environments/SuggestInput';
import { cellInputSx } from './KeyValueTable';

type Props = { names: string[]; rows: KeyValue[]; onChange: (rows: KeyValue[]) => void };

/** The rows follow the ":name" parts of the address. */
export default function PathParams({ names, rows, onChange }: Props) {
  const { t } = useTranslation();
  if (names.length === 0) return null;
  const valueOf = (name: string) => rows.find((row) => row.key === name)?.value ?? '';
  return (
    <Box sx={{ mb: 2 }}>
      <Typography
        id="path-params"
        variant="body2"
        sx={{ px: 1.25, py: 0.75, fontWeight: 500, color: 'text.secondary' }}
      >
        {t('requests.path_params')}
      </Typography>
      <Box component="ul" aria-labelledby="path-params" sx={{ m: 0, p: 0, listStyle: 'none' }}>
        {names.map((name) => (
          <Box
            component="li"
            key={name}
            sx={{
              display: 'grid',
              gridTemplateColumns: '36% 1fr',
              alignItems: 'center',
              borderBottom: '1px solid',
              borderColor: 'divider',
            }}
          >
            <Box
              component="span"
              sx={{
                px: 1.25,
                fontFamily: monoFamily,
                fontSize: 13,
                color: 'primary.main',
                overflowWrap: 'anywhere',
              }}
            >
              {name}
            </Box>
            <SuggestInput
              label={t('requests.path_param_value', { name })}
              value={valueOf(name)}
              placeholder={t('requests.value')}
              onChange={(value) =>
                onChange([
                  ...rows.filter((row) => row.key !== name && names.includes(row.key)),
                  { key: name, value, enabled: true },
                ])
              }
              sx={cellInputSx}
            />
          </Box>
        ))}
      </Box>
    </Box>
  );
}
