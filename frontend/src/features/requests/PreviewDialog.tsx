import { useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import { useTranslation } from 'react-i18next';
import { usePreviewRequestQuery } from '../../shared/api/api';
import type { Preview } from '../../shared/api/types';
import { copyText } from '../../shared/lib/clipboard';
import { monoFamily } from '../../shared/theme/themePrimitives';
import { appearSx } from '../../shared/ui/motion';
import QueryGate from '../../shared/ui/QueryGate';
import { useNotify } from '../../shared/ui/useNotify';
import { useEnvironment } from '../environments/useEnvironment';
import type { RequestTab } from './workspaceSlice';

const VIEWS = ['request', 'curl', 'powershell', 'python', 'javascript'] as const;
type View = (typeof VIEWS)[number];

function describeBody(preview: Preview): string {
  if (preview.parts) {
    return preview.parts
      .map((part) => `${part.name}: ${part.file === null ? part.value : `@${part.file}`}`)
      .join('\n');
  }
  return preview.file ? `@${preview.file}` : (preview.body ?? '');
}

const asText = (preview: Preview) =>
  [
    `${preview.method} ${preview.url}`,
    ...preview.headers.map(([name, value]) => `${name}: ${value}`),
    '',
    describeBody(preview),
  ]
    .join('\n')
    .trimEnd();

export default function PreviewDialog({ tab, onClose }: { tab: RequestTab; onClose: () => void }) {
  const { t } = useTranslation();
  const { notify } = useNotify();
  const { selected } = useEnvironment();
  const [view, setView] = useState<View>('request');
  const [showSecrets, setShowSecrets] = useState(false);
  const query = usePreviewRequestQuery({
    project_id: tab.projectId,
    environment_id: selected?.id ?? null,
    collection_id: tab.collectionId,
    spec: tab.draft,
    show_secrets: showSecrets,
  });
  const text = query.data && (view === 'request' ? asText(query.data) : query.data.code[view]);

  async function handleCopy() {
    try {
      await copyText(text ?? '');
      notify(t('common.copied'));
    } catch {
      notify(t('common.copy_failed'), 'error');
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>{t('requests.preview')}</DialogTitle>
      <DialogContent>
        <Tabs
          value={view}
          onChange={(_event, value: View) => setView(value)}
          variant="scrollable"
          aria-label={t('requests.preview_view')}
          sx={{ mb: 1.5 }}
        >
          {VIEWS.map((name) => (
            <Tab
              key={name}
              value={name}
              label={t(`requests.preview_${name}`)}
              id={`preview-tab-${name}`}
              aria-controls="preview-section"
            />
          ))}
        </Tabs>
        <QueryGate query={query}>
          {(preview) => (
            <>
              {preview.missing_variables.length > 0 && (
                <Alert severity="warning" sx={{ mb: 1.5 }}>
                  {t('requests.missing_variables', { names: preview.missing_variables.join(', ') })}
                </Alert>
              )}
              {preview.cyclic_variables.length > 0 && (
                <Alert severity="error" sx={{ mb: 1.5 }}>
                  {t('errors.cyclic_variables', { names: preview.cyclic_variables.join(', ') })}
                </Alert>
              )}
              <Box
                key={view}
                component="pre"
                role="tabpanel"
                id="preview-section"
                aria-labelledby={`preview-tab-${view}`}
                tabIndex={0}
                sx={{
                  ...appearSx,
                  m: 0,
                  p: 1.5,
                  minHeight: 200,
                  maxHeight: '50vh',
                  overflow: 'auto',
                  border: '1px solid',
                  borderColor: 'divider',
                  borderRadius: 1,
                  bgcolor: 'background.paper',
                  fontFamily: monoFamily,
                  fontSize: 13,
                  lineHeight: 1.55,
                  whiteSpace: 'pre-wrap',
                  overflowWrap: 'anywhere',
                }}
              >
                {text}
              </Box>
              {preview.truncated && (
                <Alert severity="info" sx={{ mt: 1.5 }}>
                  {t('requests.preview_truncated')}
                </Alert>
              )}
            </>
          )}
        </QueryGate>
      </DialogContent>
      <DialogActions>
        {query.data?.has_secrets && (
          <FormControlLabel
            label={t('requests.show_secrets')}
            control={
              <Switch
                checked={showSecrets}
                onChange={(event) => setShowSecrets(event.target.checked)}
              />
            }
            sx={{ mr: 'auto', ml: 0 }}
          />
        )}
        <Button onClick={onClose}>{t('common.close')}</Button>
        <Button variant="contained" disabled={!text} onClick={() => void handleCopy()}>
          {t('common.copy')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
