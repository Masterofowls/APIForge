import { useState, type ClipboardEvent } from 'react';
import VisibilityRoundedIcon from '@mui/icons-material/VisibilityRounded';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useAppDispatch } from '../../app/store';
import { useParseCurlMutation } from '../../shared/api/api';
import type { RequestSpec } from '../../shared/api/types';
import { monoFamily } from '../../shared/theme/themePrimitives';
import { panelSx } from '../../shared/ui/panel';
import { methodColor } from '../../shared/ui/tones';
import { useNotify } from '../../shared/ui/useNotify';
import CreateVariableDialog from '../environments/CreateVariableDialog';
import { useEnvironment } from '../environments/useEnvironment';
import { useSuggestions } from '../environments/useSuggestions';
import PreviewDialog from './PreviewDialog';
import { isCurl, METHODS, missingVariables, nameFromUrl, sentText } from './spec';
import { draftChanged, draftCreated, isDirty, type RequestTab } from './workspaceSlice';

type Props = {
  tab: RequestTab;
  pending: boolean;
  onSend: () => void;
  onStop: () => void;
  onSave: () => void;
};

// The bar draws one frame around all of its fields.
const bareField = {
  '& .MuiInputBase-root, & .MuiInputBase-root:hover, & .MuiInputBase-root.Mui-focused': {
    border: 'none',
    outline: 'none',
    boxShadow: 'none',
    bgcolor: 'transparent',
  },
};

export default function RequestBar({ tab, pending, onSend, onStop, onSave }: Props) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { selected } = useEnvironment();
  const { draft } = tab;
  const change = (changes: Partial<RequestSpec>) =>
    dispatch(draftChanged({ tabId: tab.id, changes }));
  const known = new Set(selected?.variables.filter((item) => item.enabled).map((item) => item.key));
  const missing = missingVariables(sentText(draft), known);
  const { notify, notifyError } = useNotify();
  const [parseCurl] = useParseCurlMutation();
  const [previewing, setPreviewing] = useState(false);
  const [creating, setCreating] = useState<string | null>(null);
  const suggestions = useSuggestions({ value: draft.url, onChange: (url) => change({ url }) });

  async function handlePaste(event: ClipboardEvent) {
    const command = event.clipboardData.getData('text');
    if (!isCurl(command)) return;
    event.preventDefault();
    try {
      const { spec, files_skipped } = await parseCurl(command).unwrap();
      const isBlank = !tab.requestId && !isDirty(tab);
      if (isBlank) change(spec);
      else dispatch(draftCreated(tab.projectId, { spec, name: nameFromUrl(spec.url) }));
      if (files_skipped) notify(t('requests.curl_files', { count: files_skipped }), 'info');
    } catch (error) {
      notifyError(error);
    }
  }

  return (
    <Box
      component="form"
      onSubmit={(event) => {
        event.preventDefault();
        // Forms in the dialogs below also reach this handler.
        if (event.target === event.currentTarget && !pending) onSend();
      }}
      sx={[
        panelSx,
        {
          flexShrink: 0,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 0.75,
          p: 0.75,
          '&:focus-within': {
            borderColor: 'primary.main',
            boxShadow: '0 0 0 1px var(--template-palette-primary-main)',
          },
        },
      ]}
    >
      <TextField
        select
        size="small"
        value={draft.method}
        onChange={(event) => change({ method: event.target.value })}
        slotProps={{ htmlInput: { 'aria-label': t('requests.method') } }}
        sx={[
          bareField,
          { width: 112 },
          (theme) => ({
            '& .MuiSelect-select': {
              borderRadius: 1,
              fontFamily: monoFamily,
              fontWeight: 700,
              fontSize: 14,
              ...methodColor(draft.method)(theme),
            },
            '& .MuiSelect-select:focus-visible': { bgcolor: 'action.selected' },
          }),
        ]}
      >
        {(METHODS.includes(draft.method) ? METHODS : [...METHODS, draft.method]).map((method) => (
          <MenuItem
            key={method}
            value={method}
            sx={[{ fontFamily: monoFamily, fontSize: 13 }, methodColor(method)]}
          >
            {method}
          </MenuItem>
        ))}
      </TextField>
      <TextField
        size="small"
        value={draft.url}
        placeholder={t('requests.url_placeholder', { example: '{{base_url}}' })}
        slotProps={{
          htmlInput: {
            'aria-label': t('requests.url'),
            'aria-describedby': missing.length > 0 ? 'missing-variables' : undefined,
            onPaste: (event: ClipboardEvent) => void handlePaste(event),
            ...suggestions.inputProps,
          },
        }}
        sx={[
          bareField,
          {
            order: { xs: 1, sm: 0 },
            flex: { xs: '1 1 100%', sm: '1 1 200px' },
            '& input': { fontFamily: monoFamily, fontSize: 15 },
          },
        ]}
      />
      {suggestions.popup}
      <IconButton
        size="small"
        aria-label={t('requests.preview')}
        title={t('requests.preview')}
        disabled={!draft.url.trim()}
        onClick={() => setPreviewing(true)}
        sx={{ ml: { xs: 'auto', sm: 0 } }}
      >
        <VisibilityRoundedIcon />
      </IconButton>
      <Button onClick={onSave} disabled={!isDirty(tab) && !!tab.requestId}>
        {t('common.save')}
      </Button>
      {pending ? (
        <Button variant="outlined" color="error" onClick={onStop} sx={{ minWidth: 96 }}>
          {t('requests.stop')}
        </Button>
      ) : (
        <Button
          type="submit"
          variant="contained"
          disabled={!draft.url.trim()}
          sx={{ minWidth: 96 }}
        >
          {t('requests.send')}
        </Button>
      )}
      {missing.length > 0 && (
        <Box
          sx={{
            order: 2,
            width: '100%',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 0.5,
            px: 1,
          }}
        >
          <Typography id="missing-variables" variant="body2" sx={{ color: 'warning.main' }}>
            {t('requests.missing_variables', { names: missing.join(', ') })}
          </Typography>
          {missing.slice(0, 5).map((name) => (
            <Button key={name} size="small" onClick={() => setCreating(name)}>
              {t('environments.create_variable', { name })}
            </Button>
          ))}
        </Box>
      )}
      {previewing && <PreviewDialog tab={tab} onClose={() => setPreviewing(false)} />}
      {creating && <CreateVariableDialog name={creating} onClose={() => setCreating(null)} />}
    </Box>
  );
}
