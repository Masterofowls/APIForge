import { useState } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { currentLanguage } from '../../shared/i18n';
import { GRPC_CODES, HTTP_CODES } from '../../shared/lib/statusCodes';
import { monoFamily } from '../../shared/theme/themePrimitives';

const NETWORK = [
  'connect_failed',
  'timeout',
  'tls_error',
  'invalid_url',
  'too_many_redirects',
  'invalid_request',
  'offline',
] as const;

export default function CodesCatalog() {
  const { t } = useTranslation();
  const language = currentLanguage();
  const [query, setQuery] = useState('');
  const wanted = query.trim().toLocaleLowerCase();
  const groups = [
    ...[
      ['HTTP', HTTP_CODES],
      ['gRPC', GRPC_CODES],
    ].map(([title, codes]) => ({
      title: title as string,
      rows: (codes as typeof HTTP_CODES).map((item) => ({
        code: String(item.code),
        text: `${item.name}: ${item[language]}`,
      })),
    })),
    {
      title: t('help.network_errors'),
      rows: NETWORK.map((code) => ({ code, text: t(`errors.${code}`) })),
    },
  ];
  return (
    <Stack sx={{ gap: 2 }}>
      <TextField
        size="small"
        type="search"
        value={query}
        placeholder={t('help.find_code')}
        onChange={(event) => setQuery(event.target.value)}
        slotProps={{ htmlInput: { 'aria-label': t('help.find_code') } }}
      />
      {groups.map(({ title, rows }) => {
        const found = rows.filter((row) =>
          `${row.code} ${row.text}`.toLocaleLowerCase().includes(wanted),
        );
        if (!found.length) return null;
        return (
          <Box key={title}>
            <Typography component="h3" variant="subtitle2" sx={{ mb: 0.5 }}>
              {title}
            </Typography>
            <Box
              component="dl"
              sx={{
                m: 0,
                display: 'grid',
                gridTemplateColumns: 'max-content 1fr',
                columnGap: 2,
                rowGap: 0.5,
                fontSize: 14,
              }}
            >
              {found.map((row) => (
                <Box key={row.code} sx={{ display: 'contents' }}>
                  <Box component="dt" sx={{ fontFamily: monoFamily, fontSize: 13 }}>
                    {row.code}
                  </Box>
                  <Box component="dd" sx={{ m: 0 }}>
                    {row.text}
                  </Box>
                </Box>
              ))}
            </Box>
          </Box>
        );
      })}
    </Stack>
  );
}
