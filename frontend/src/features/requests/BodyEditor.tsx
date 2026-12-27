import { lazy, Suspense } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Select from '@mui/material/Select';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import type { BodyMode, FormField, RequestBody } from '../../shared/api/types';
import { formatTemplateJson, formatXml } from '../../shared/lib/syntax';
import { useNotify } from '../../shared/ui/useNotify';
import SuggestInput from '../environments/SuggestInput';
import { useVariableHints } from '../environments/useVariableHints';
import { editorFrameSx } from './editorFrame';
import FilePicker from './FilePicker';
import KeyValueTable, { cellInputSx } from './KeyValueTable';
import { emptyField } from './spec';
import type { RequestTab } from './workspaceSlice';

const CodeEditor = lazy(() => import('../../shared/ui/CodeEditor'));
const GraphqlEditor = lazy(() => import('../graphql/GraphqlEditor'));
const MODES: BodyMode[] = [
  'none',
  'json',
  'graphql',
  'xml',
  'yaml',
  'text',
  'form',
  'multipart',
  'file',
];

type Props = { tab: RequestTab; onChange: (body: RequestBody) => void };

export default function BodyEditor({ tab, onChange }: Props) {
  const { body } = tab.draft;
  const hints = useVariableHints();
  const { t } = useTranslation();
  const { notify } = useNotify();
  const update = (changes: Partial<RequestBody>) => onChange({ ...body, ...changes });

  function handleFormat() {
    const text = body.mode === 'xml' ? formatXml(body.text) : formatTemplateJson(body.text);
    if (text === null)
      notify(t(`requests.format_failed${body.mode === 'xml' ? '_xml' : ''}`), 'error');
    else update({ text });
  }

  function renderField(row: FormField, index: number, change: (value: Partial<FormField>) => void) {
    return (
      <Stack direction="row" sx={{ alignItems: 'center' }}>
        <Select
          size="small"
          variant="standard"
          disableUnderline
          value={row.type}
          onChange={(event) => change({ type: event.target.value })}
          inputProps={{ 'aria-label': t('requests.row_type', { row: index + 1 }) }}
          sx={{ pl: 1.25, width: 90, flexShrink: 0, fontSize: 13 }}
        >
          <MenuItem value="text">{t('requests.field_text')}</MenuItem>
          <MenuItem value="file">{t('requests.field_file')}</MenuItem>
        </Select>
        {row.type === 'file' ? (
          <FilePicker fileName={row.file_name} onPick={change} />
        ) : (
          <SuggestInput
            label={t('requests.row_value', { row: index + 1 })}
            value={row.value}
            onChange={(value) => change({ value })}
            sx={cellInputSx}
          />
        )}
      </Stack>
    );
  }

  return (
    <Stack sx={{ gap: 1.5, height: '100%' }}>
      <Stack direction="row" sx={{ gap: 1 }}>
        <TextField
          select
          size="small"
          value={body.mode}
          onChange={(event) => update({ mode: event.target.value as BodyMode })}
          slotProps={{ htmlInput: { 'aria-label': t('requests.body_mode') } }}
          sx={{ width: 190 }}
        >
          {MODES.map((mode) => (
            <MenuItem key={mode} value={mode}>
              {t(`requests.body_${mode}`)}
            </MenuItem>
          ))}
        </TextField>
        {(body.mode === 'json' || body.mode === 'xml') && (
          <Button size="small" onClick={handleFormat} disabled={!body.text.trim()}>
            {t('requests.format')}
          </Button>
        )}
      </Stack>
      {body.mode === 'none' && (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {t('requests.body_none_text')}
        </Typography>
      )}
      {body.mode === 'graphql' && (
        <Suspense fallback={null}>
          <GraphqlEditor tab={tab} onChange={update} />
        </Suspense>
      )}
      {(body.mode === 'json' ||
        body.mode === 'xml' ||
        body.mode === 'yaml' ||
        body.mode === 'text') && (
        <Box sx={[editorFrameSx, { flexGrow: 1, minHeight: 140 }]}>
          <Suspense fallback={null}>
            <CodeEditor
              value={body.text}
              label={t('requests.body')}
              language={body.mode}
              variables={hints}
              onChange={(text) => update({ text })}
            />
          </Suspense>
        </Box>
      )}
      {(body.mode === 'form' || body.mode === 'multipart') && (
        <KeyValueTable
          label={t('requests.body')}
          rows={body.fields}
          createRow={emptyField}
          onChange={(fields) => update({ fields })}
          renderValue={body.mode === 'multipart' ? renderField : undefined}
        />
      )}
      {body.mode === 'file' && (
        <Box>
          <FilePicker fileName={body.file_name} onPick={update} />
        </Box>
      )}
    </Stack>
  );
}
