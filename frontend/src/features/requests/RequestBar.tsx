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
import { requestProblems } from './problems';
import UrlActions from './UrlActions';
import { isCurl, METHODS, missingVariables, nameFromUrl, sentText } from './spec';
import { draftChanged, draftCreated, isDirty, type RequestTab } from './workspaceSlice';

type Props = {
  tab: RequestTab;
  pending: boolean;
  /** Set for a request that needs an open connection. */
  connection: 'closed' | 'open' | null;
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

const PROTOCOLS: Record<string, RequestSpec['protocol']> = { WS: 'websocket', GRPC: 'grpc' };

export default function RequestBar(props: Props) {
  const { tab, pending, connection, onSend, onStop, onSave } = props;
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { selected } = useEnvironment();
  const { draft } = tab;
  const change = (changes: Partial<RequestSpec>) =>
    dispatch(draftChanged({ tabId: tab.id, changes }));
  const chosen =
    draft.protocol === 'websocket' ? 'WS' : draft.protocol === 'grpc' ? 'GRPC' : draft.method;

  function pickMethod(value: string) {
    const protocol = PROTOCOLS[value] ?? 'http';
    // Leaving WebSocket or gRPC must not keep their name as an HTTP method.
    change({ protocol, method: value });
  }
  const known = new Set(selected?.variables.filter((item) => item.enabled).map((item) => item.key));
  const missing = missingVariables(sentText(draft), known);
  const problems = requestProblems(draft);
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
        value={chosen}
        onChange={(event) => pickMethod(event.target.value)}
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
              ...methodColor(chosen)(theme),
            },
            '& .MuiSelect-select:focus-visible': { bgcolor: 'action.selected' },
          }),
        ]}
      >
        {[...new Set([...METHODS, 'WS', 'GRPC', chosen])].map((method) => (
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
        style={{ display: draft.protocol === 'http' ? undefined : 'none' }}
        aria-label={t('requests.preview')}
        title={t('requests.preview')}
        disabled={!draft.url.trim()}
        onClick={() => setPreviewing(true)}
        sx={{ ml: { xs: 'auto', sm: 0 } }}
      >
        <VisibilityRoundedIcon />
      </IconButton>
      {draft.protocol === 'http' && <UrlActions tab={tab} />}
      <Button onClick={onSave} disabled={!isDirty(tab) && !!tab.requestId}>
        {t('common.save')}
      </Button>
      {/* Keys keep these apart: a stop button that turned into the submit button in place
          would submit the form with the same click. */}
      {connection === 'open' ? (
        <Button
          key="disconnect"
          variant="outlined"
          color="error"
          onClick={onStop}
          sx={{ minWidth: 96 }}
        >
          {t('streams.disconnect')}
        </Button>
      ) : pending ? (
        <Button key="stop" variant="outlined" color="error" onClick={onStop} sx={{ minWidth: 96 }}>
          {t('requests.stop')}
        </Button>
      ) : (
        <Button
          key="send"
          type="submit"
          variant="contained"
          disabled={!draft.url.trim()}
          sx={{ minWidth: 96 }}
        >
          {t(connection ? 'streams.connect' : 'requests.send')}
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
      {problems.length > 0 && (
        <Box
          component="ul"
          aria-label={t('lint.title')}
          aria-live="polite"
          sx={{ order: 3, width: '100%', m: 0, px: 1, listStyle: 'none' }}
        >
          {problems.slice(0, 4).map((problem) => (
            <Typography
              key={`${problem.code} ${problem.name}`}
              component="li"
              variant="body2"
              sx={{ color: 'warning.main', overflowWrap: 'anywhere' }}
            >
              {t(`lint.${problem.code}`, { name: problem.name })}
            </Typography>
          ))}
        </Box>
      )}
      {previewing && <PreviewDialog tab={tab} onClose={() => setPreviewing(false)} />}
      {creating && <CreateVariableDialog name={creating} onClose={() => setCreating(null)} />}
    </Box>
  );
}
