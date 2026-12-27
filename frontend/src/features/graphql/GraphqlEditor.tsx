import { useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { graphql } from 'cm6-graphql';
import { linter } from '@codemirror/lint';
import {
  buildClientSchema,
  getIntrospectionQuery,
  parse,
  print,
  type GraphQLError,
  type GraphQLSchema,
} from 'graphql';
import { useTranslation } from 'react-i18next';
import { useSendHiddenMutation } from '../../shared/api/api';
import { describeError, errorText } from '../../shared/api/errors';
import type { RequestBody } from '../../shared/api/types';
import CodeEditor from '../../shared/ui/CodeEditor';
import { useEnvironment } from '../environments/useEnvironment';
import { useVariableHints } from '../environments/useVariableHints';
import { editorFrameSx } from '../requests/editorFrame';
import { emptySpec } from '../requests/spec';
import type { RequestTab } from '../requests/workspaceSlice';
import { operationNames } from '../streams/protocol';

// Schemas are large, so they stay outside the store; the address tells which one to use.
const schemas = new Map<string, GraphQLSchema>();

const syntaxOnly = linter((view) => {
  const text = view.state.doc.toString();
  if (!text.trim()) return [];
  try {
    parse(text);
    return [];
  } catch (error) {
    const from = Math.min((error as GraphQLError).positions?.[0] ?? 0, text.length - 1);
    return [{ from, to: from + 1, severity: 'error', message: (error as GraphQLError).message }];
  }
});

// Printing a parsed query would drop its comments.
function canFormat(text: string): boolean {
  if (!text.trim() || text.includes('#')) return false;
  try {
    parse(text);
    return true;
  } catch {
    return false;
  }
}

type Props = { tab: RequestTab; onChange: (changes: Partial<RequestBody>) => void };

export default function GraphqlEditor({ tab, onChange }: Props) {
  const { t } = useTranslation();
  const { selected } = useEnvironment();
  const hints = useVariableHints();
  const [send, { isLoading }] = useSendHiddenMutation();
  const [, setLoadedAt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const { draft } = tab;
  const schemaKey = `${tab.projectId} ${selected?.id ?? ''} ${draft.url}`;
  const schema = schemas.get(schemaKey);
  const operations = operationNames(draft.body.text);
  // With a schema cm6-graphql underlines errors itself; without one only the syntax is checked.
  const extensions = useMemo(
    () => (schema ? [graphql(schema)] : [graphql(), syntaxOnly]),
    [schema],
  );

  function format() {
    onChange({ text: print(parse(draft.body.text)) });
  }

  async function loadSchema() {
    setError(null);
    try {
      const result = await send({
        project_id: tab.projectId,
        environment_id: selected?.id ?? null,
        collection_id: tab.collectionId,
        spec: {
          ...draft,
          method: 'POST',
          assertions: [],
          body: { ...emptySpec().body, mode: 'graphql', text: getIntrospectionQuery() },
        },
      }).unwrap();
      if (result.error) {
        setError(describeError(t, result.error.code, result.error.names, result.error.message));
        return;
      }
      schemas.set(schemaKey, buildClientSchema(JSON.parse(result.body).data));
      setLoadedAt(Date.now());
    } catch (failure) {
      const fromServer = typeof failure === 'object' && failure !== null && 'data' in failure;
      setError(fromServer ? errorText(t, failure) : t('requests.schema_failed'));
    }
  }

  return (
    <Stack sx={{ flexGrow: 1, minHeight: 260, gap: 1 }}>
      <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button
          size="small"
          variant="outlined"
          loading={isLoading}
          disabled={!draft.url.trim()}
          onClick={() => void loadSchema()}
        >
          {t(schema ? 'requests.schema_reload' : 'requests.schema_load')}
        </Button>
        <Button size="small" disabled={!canFormat(draft.body.text)} onClick={format}>
          {t('requests.format')}
        </Button>
        {operations.length > 1 && (
          <TextField
            select
            size="small"
            label={t('requests.operation')}
            value={operations.includes(draft.body.operation) ? draft.body.operation : ''}
            onChange={(event) => onChange({ operation: event.target.value })}
            sx={{ minWidth: 180 }}
          >
            {operations.map((name) => (
              <MenuItem key={name} value={name}>
                {name}
              </MenuItem>
            ))}
          </TextField>
        )}
        <Typography
          role="status"
          variant="body2"
          sx={{ color: error ? 'error.main' : 'text.secondary' }}
        >
          {error ?? t(schema ? 'requests.schema_ready' : 'requests.schema_hint')}
        </Typography>
      </Stack>
      <Box sx={[editorFrameSx, { flex: '2 1 0', minHeight: 120 }]}>
        <CodeEditor
          value={draft.body.text}
          label={t('requests.graphql_query')}
          language="text"
          extensions={extensions}
          onChange={(text) => onChange({ text })}
        />
      </Box>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {t('requests.graphql_variables')}
      </Typography>
      <Box sx={[editorFrameSx, { flex: '1 1 0', minHeight: 72 }]}>
        <CodeEditor
          value={draft.body.variables}
          label={t('requests.graphql_variables')}
          language="json"
          variables={hints}
          onChange={(variables) => onChange({ variables })}
        />
      </Box>
    </Stack>
  );
}
