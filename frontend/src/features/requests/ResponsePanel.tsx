import { lazy, Suspense, useMemo, useRef, useState, type FormEvent } from 'react';
import { openSearchPanel } from '@codemirror/search';
import CompareArrowsRoundedIcon from '@mui/icons-material/CompareArrowsRounded';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded';
import FilterAltRoundedIcon from '@mui/icons-material/FilterAltRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import type { ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { useTranslation } from 'react-i18next';
import { useFilterResponseMutation } from '../../shared/api/api';
import { describeError, errorText } from '../../shared/api/errors';
import type { ExecutionResult } from '../../shared/api/types';
import { copyText } from '../../shared/lib/clipboard';
import { bytesFromBase64, saveBlob } from '../../shared/lib/download';
import { formatDuration, formatSize } from '../../shared/lib/format';
import { formatJson } from '../../shared/lib/json';
import { monoFamily } from '../../shared/theme/themePrimitives';
import { codeLinks } from '../../shared/ui/codeLinks';
import { appearSx } from '../../shared/ui/motion';
import { panelSx } from '../../shared/ui/panel';
import StatusCode from '../../shared/ui/StatusCode';
import { statusTone, toneColor } from '../../shared/ui/tones';
import { useNotify } from '../../shared/ui/useNotify';
import ConnectionCheck from '../network/ConnectionCheck';
import AssertionResults from './AssertionResults';
import { errorReport, hasErrors } from './report';
import type { TabResult } from './resultsSlice';

const CodeEditor = lazy(() => import('../../shared/ui/CodeEditor'));
const SECTIONS = ['body', 'headers', 'checks'] as const;
export type ResponseSection = (typeof SECTIONS)[number];
type View = 'formatted' | 'raw' | 'page';
const NETWORK_ERRORS = ['connect_failed', 'timeout', 'tls_error', 'network_error'];

type ViewProps = {
  section: ResponseSection;
  onSectionChange: (section: ResponseSection) => void;
  onOpenLink: (url: string) => void;
  onCompare: (left: string, right: string) => void;
};
type Props = ViewProps & {
  state: TabResult | undefined;
  /** What a failed request was sent to, for the check of the connection. */
  target: { projectId: string; environmentId: string | null; url: string };
};

const contentType = (result: ExecutionResult) =>
  result.headers.find(([name]) => name.toLowerCase() === 'content-type')?.[1].split(';')[0] ?? '';

export default function ResponsePanel(props: Props) {
  const { t } = useTranslation();
  const { state } = props;
  return (
    <Box
      component="section"
      aria-label={t('response.title')}
      aria-busy={state?.pending ?? false}
      sx={[panelSx, { height: '100%', display: 'flex', flexDirection: 'column' }]}
    >
      <ResponseContent {...props} />
    </Box>
  );
}

function ResponseContent({ state, target, ...view }: Props) {
  const { t } = useTranslation();
  if (!state) {
    return (
      <Stack sx={{ m: 'auto', p: 2, gap: 0.5, textAlign: 'center' }}>
        <Typography>{t('response.empty')}</Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {t('response.shortcut')}
        </Typography>
      </Stack>
    );
  }
  if (state.pending) {
    return (
      // A quick answer comes before the progress would only blink.
      <Box role="status" sx={{ ...appearSx, animationDelay: '150ms', animationFillMode: 'both' }}>
        <LinearProgress aria-label={t('response.pending')} />
        <Typography sx={{ p: 2 }}>{t('response.pending')}</Typography>
      </Box>
    );
  }
  const failure = state.result?.error;
  if (failure || !state.result) {
    return (
      <Alert severity="error" sx={{ m: 2 }}>
        <Typography component="p" sx={{ fontWeight: 600 }}>
          {t('response.failed')}
        </Typography>
        {failure
          ? describeError(t, failure.code, failure.names, failure.message)
          : errorText(t, state.error)}
        {state.result && (
          <Box sx={{ mt: 1 }}>
            <CopyButton label={t('response.copy_errors')} text={errorReport(state.result)} />
          </Box>
        )}
        {failure && NETWORK_ERRORS.includes(failure.code) && (
          <Box sx={{ mt: 1 }}>
            <ConnectionCheck {...target} />
          </Box>
        )}
      </Alert>
    );
  }
  return <ResponseView result={state.result} previousId={state.previousId} {...view} />;
}

type ResponseViewProps = ViewProps & { result: ExecutionResult; previousId: string | null };

function ResponseView(props: ResponseViewProps) {
  const { result, previousId, section, onSectionChange, onOpenLink, onCompare } = props;
  const { t } = useTranslation();
  const [view, setView] = useState<View>('formatted');
  const [filterOpen, setFilterOpen] = useState(false);
  const [filtered, setFiltered] = useState<string | null>(null);
  const linkTitle = t('response.open_link');
  const links = useMemo(() => [codeLinks(linkTitle, onOpenLink)], [linkTitle, onOpenLink]);
  const editor = useRef<ReactCodeMirrorRef>(null);
  const formatted = useMemo(
    () => (result.body_encoding === 'text' && result.body ? formatJson(result.body) : null),
    [result],
  );
  const color = toneColor(statusTone(result.status_code));
  const passed = result.assertions.filter((item) => item.passed).length;
  const total = result.assertions.length;
  const type = contentType(result);
  const isText = result.body_encoding === 'text';
  const isPage = isText && /^(text\/html|application\/xhtml\+xml)$/i.test(type);
  const isXml = isPage || /[/+]xml$/i.test(type);
  const language = formatted !== null ? 'json' : isXml ? 'xml' : 'text';
  const shownBody = filtered ?? (view !== 'raw' && formatted !== null ? formatted : result.body);

  const copy = useCopy();

  function handleDownload() {
    const content = isText ? result.body : bytesFromBase64(result.body);
    const extension = formatted ? 'json' : isText ? 'txt' : (type.split('/')[1] ?? 'bin');
    saveBlob(new Blob([content], { type }), `response.${extension.replace(/\W.*/, '')}`);
  }

  const labels: Record<ResponseSection, string> = {
    body: t('response.body'),
    headers: `${t('response.headers')} (${result.headers.length})`,
    checks: total ? `${t('response.checks')} (${passed}/${total})` : t('response.checks'),
  };

  return (
    <>
      {type === 'text/event-stream' && (
        <Alert severity="info">{t('response.event_stream')}</Alert>
      )}
      <Stack
        direction="row"
        role="status"
        sx={{
          flexWrap: 'wrap',
          alignItems: 'stretch',
        }}
      >
        <Box
          sx={{
            px: 2,
            py: 1,
            display: 'flex',
            alignItems: 'baseline',
            gap: 1,
            color,
            bgcolor: `color-mix(in srgb, currentColor 11%, transparent)`,
          }}
        >
          <Box component="span" sx={{ fontFamily: monoFamily, fontSize: 24, fontWeight: 700 }}>
            <StatusCode code={result.status_code} grpc={result.method === 'GRPC'} />
          </Box>
          <span>{result.reason}</span>
        </Box>
        <Metric label={t('response.time')} value={formatDuration(result.duration_ms)} />
        <Metric label={t('response.size')} value={formatSize(result.size)} />
        {total > 0 && (
          <Metric
            label={t('response.checks')}
            value={t('response.checks_value', { passed, total })}
            color={passed === total ? 'success.main' : 'error.main'}
          />
        )}
        <Box sx={{ ml: 'auto' }} />
        {hasErrors(result) && (
          <CopyButton label={t('response.copy_errors')} text={errorReport(result)} />
        )}
        {previousId && result.history_id && (
          <Button
            size="small"
            startIcon={<CompareArrowsRoundedIcon />}
            onClick={() => onCompare(previousId, result.history_id ?? '')}
            sx={{ mr: 1, alignSelf: 'center' }}
          >
            {t('response.compare')}
          </Button>
        )}
      </Stack>
      {result.truncated && (
        <Alert severity="warning" sx={{ mx: 2, mt: 1 }}>
          {t(`response.truncated_${result.truncated}`)}
        </Alert>
      )}
      <Stack
        direction="row"
        sx={{
          px: 1,
          py: 0.75,
          gap: 0.5,
          flexWrap: 'wrap',
          alignItems: 'center',
        }}
      >
        <Tabs
          value={section}
          onChange={(_event, value: ResponseSection) => onSectionChange(value)}
          aria-label={t('response.sections')}
          sx={{ mr: 'auto' }}
        >
          {SECTIONS.map((name) => (
            <Tab
              key={name}
              value={name}
              label={labels[name]}
              id={`response-tab-${name}`}
              aria-controls="response-section"
            />
          ))}
        </Tabs>
        {section === 'body' && result.body && (
          <>
            {(formatted !== null || isPage) && (
              <ToggleButtonGroup
                exclusive
                size="small"
                value={isPage && view === 'formatted' ? 'raw' : view}
                onChange={(_event, value: typeof view | null) => value && setView(value)}
                aria-label={t('response.view')}
              >
                {isPage ? (
                  <ToggleButton value="page">{t('response.page')}</ToggleButton>
                ) : (
                  <ToggleButton value="formatted">{t('response.formatted')}</ToggleButton>
                )}
                <ToggleButton value="raw">{t('response.raw')}</ToggleButton>
              </ToggleButtonGroup>
            )}
            {formatted !== null && (
              <IconButton
                size="small"
                aria-label={t('response.filter')}
                aria-expanded={filterOpen}
                title={t('response.filter')}
                onClick={() => {
                  setFilterOpen(!filterOpen);
                  setFiltered(null);
                }}
              >
                <FilterAltRoundedIcon />
              </IconButton>
            )}
            {isText && view !== 'page' && (
              <IconButton
                size="small"
                aria-label={t('response.search')}
                title={t('response.search')}
                onClick={() => editor.current?.view && openSearchPanel(editor.current.view)}
              >
                <SearchRoundedIcon />
              </IconButton>
            )}
            {isText && (
              <IconButton
                size="small"
                aria-label={t('response.copy')}
                title={t('response.copy')}
                onClick={() => void copy(shownBody)}
              >
                <ContentCopyRoundedIcon />
              </IconButton>
            )}
            <IconButton
              size="small"
              aria-label={t('response.download')}
              title={t('response.download')}
              onClick={handleDownload}
            >
              <DownloadRoundedIcon />
            </IconButton>
          </>
        )}
      </Stack>
      {section === 'body' && filterOpen && formatted !== null && (
        <JsonFilter body={result.body} onResult={setFiltered} />
      )}
      <Box
        key={section}
        role="tabpanel"
        id="response-section"
        aria-labelledby={`response-tab-${section}`}
        sx={{ ...appearSx, flexGrow: 1, minHeight: 0, overflow: 'auto' }}
      >
        {section === 'body' &&
          (!result.body ? (
            <Typography sx={{ p: 2 }}>{t('response.empty_body')}</Typography>
          ) : isPage && view === 'page' ? (
            // Without any sandbox permission the page cannot run scripts or reach the app.
            <Box
              component="iframe"
              sandbox=""
              srcDoc={result.body}
              title={t('response.page')}
              sx={{ display: 'block', width: '100%', height: '100%', border: 0, bgcolor: '#fff' }}
            />
          ) : isText ? (
            <Suspense fallback={null}>
              <CodeEditor
                editorRef={editor}
                value={shownBody}
                label={t('response.body')}
                language={language}
                extensions={links}
                readOnly
              />
            </Suspense>
          ) : type.startsWith('image/') && !result.truncated ? (
            <Box
              component="img"
              src={`data:${type};base64,${result.body}`}
              alt={t('response.image')}
              sx={{ display: 'block', maxWidth: '100%', p: 2 }}
            />
          ) : (
            <Typography sx={{ p: 2 }}>{t('response.binary')}</Typography>
          ))}
        {section === 'headers' && (
          <Box component="dl" sx={{ m: 0, p: 2, fontFamily: monoFamily, fontSize: 13 }}>
            {result.headers.map(([name, value], index) => (
              <Box
                key={index}
                sx={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(120px, 220px) 1fr',
                  gap: 2,
                  py: 0.5,
                  overflowWrap: 'anywhere',
                }}
              >
                <Box component="dt" sx={{ color: 'text.secondary' }}>
                  {name}
                </Box>
                <Box component="dd" sx={{ m: 0 }}>
                  {value}
                </Box>
              </Box>
            ))}
          </Box>
        )}
        {section === 'checks' && (
          <Box sx={{ p: 2 }}>
            {result.captured.length > 0 && (
              <Typography variant="body2" sx={{ mb: 1 }}>
                {t('response.captured', { names: result.captured.join(', ') })}
              </Typography>
            )}
            {total ? (
              <AssertionResults results={result.assertions} />
            ) : (
              <Typography>{t('response.no_checks')}</Typography>
            )}
            {result.console.length > 0 && (
              <Box sx={{ mt: 2 }}>
                <Typography component="h3" variant="subtitle2">
                  {t('response.console')}
                </Typography>
                <Box
                  component="pre"
                  sx={{
                    m: 0,
                    fontFamily: monoFamily,
                    fontSize: 13,
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {result.console.join('\n')}
                </Box>
              </Box>
            )}
          </Box>
        )}
      </Box>
    </>
  );
}

function useCopy() {
  const { t } = useTranslation();
  const { notify } = useNotify();
  return async (text: string) => {
    try {
      await copyText(text);
      notify(t('common.copied'));
    } catch {
      notify(t('common.copy_failed'), 'error');
    }
  };
}

function CopyButton({ label, text }: { label: string; text: string }) {
  const copy = useCopy();
  return (
    <Button
      size="small"
      color="inherit"
      startIcon={<ContentCopyRoundedIcon />}
      onClick={() => void copy(text)}
      sx={{ mr: 1, alignSelf: 'center' }}
    >
      {label}
    </Button>
  );
}

type FilterProps = { body: string; onResult: (text: string | null) => void };

function JsonFilter({ body, onResult }: FilterProps) {
  const { t } = useTranslation();
  const [filterResponse] = useFilterResponseMutation();
  const [path, setPath] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!path.trim()) {
      onResult(null);
      return;
    }
    try {
      const { result } = await filterResponse({ path: path.trim(), body }).unwrap();
      onResult(result === null ? null : (formatJson(result) ?? result));
      if (result === null) setError(t('response.filter_empty'));
    } catch (failure) {
      onResult(null);
      setError(errorText(t, failure));
    }
  }

  return (
    <Stack
      component="form"
      direction="row"
      onSubmit={handleSubmit}
      sx={{ px: 1.5, pb: 1, gap: 1, alignItems: 'flex-start' }}
    >
      <TextField
        autoFocus
        fullWidth
        size="small"
        value={path}
        placeholder="$.items[*].id"
        onChange={(event) => setPath(event.target.value)}
        error={error !== null}
        helperText={error}
        slotProps={{
          htmlInput: { 'aria-label': t('response.filter'), spellCheck: false, maxLength: 1000 },
        }}
        sx={{ '& input': { fontFamily: monoFamily, fontSize: 13 } }}
      />
      <Button type="submit" variant="outlined">
        {t('response.filter_apply')}
      </Button>
    </Stack>
  );
}

function Metric({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <Stack direction="row" sx={{ gap: 0.75, alignItems: 'center', py: 1, pl: 2, pr: 1 }}>
      <Box component="span" sx={{ color: 'text.secondary' }}>
        {label}
      </Box>
      <Box component="span" sx={{ fontWeight: 600, color }}>
        {value}
      </Box>
    </Stack>
  );
}
