import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import type { ImportPreview } from '../../shared/api/types';
import { monoFamily } from '../../shared/theme/themePrimitives';
import MethodLabel from '../../shared/ui/MethodLabel';

export default function ImportPreviewView({ preview }: { preview: ImportPreview }) {
  const { t } = useTranslation();
  return (
    <Box sx={{ display: 'grid', gap: 1.5 }}>
      <Box>
        <Typography variant="h6" component="h3" sx={{ overflowWrap: 'anywhere' }}>
          {preview.name}
        </Typography>
        <Typography variant="body2" role="status" sx={{ color: 'text.secondary' }}>
          {preview.kind === 'environment'
            ? t('import.environment', { variables: preview.variables })
            : t('import.collection', {
                requests: preview.requests.length,
                variables: preview.variables,
              })}
        </Typography>
      </Box>
      {preview.warnings.length > 0 && (
        <Alert severity="warning">
          {t('collections.import_warnings')}{' '}
          {preview.warnings
            .map(({ code, count }) => t(`collections.warning_${code}`, { count }))
            .join('; ')}
        </Alert>
      )}
      {preview.requests.length > 0 && (
        <Box
          component="ul"
          aria-label={t('import.requests')}
          tabIndex={0}
          sx={{
            listStyle: 'none',
            m: 0,
            p: 0,
            maxHeight: 'min(320px, 40vh)',
            overflowY: 'auto',
            border: '1px solid',
            borderColor: 'divider',
            borderRadius: 1,
          }}
        >
          {preview.requests.map((request, index) => (
            <Box
              component="li"
              // Two requests of a file may share the name and the address.
              key={index}
              sx={{ display: 'flex', gap: 1.5, alignItems: 'baseline', px: 1.5, py: 0.75 }}
            >
              <MethodLabel method={request.method} aligned />
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="body2">{request.name}</Typography>
                <Typography
                  noWrap
                  title={request.url}
                  sx={{ fontFamily: monoFamily, fontSize: 12, color: 'text.secondary' }}
                >
                  {request.url}
                </Typography>
              </Box>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}
