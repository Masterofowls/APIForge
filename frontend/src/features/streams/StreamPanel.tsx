import { lazy, memo, Suspense, useLayoutEffect, useRef } from 'react';
import ArrowDownwardRoundedIcon from '@mui/icons-material/ArrowDownwardRounded';
import ArrowUpwardRoundedIcon from '@mui/icons-material/ArrowUpwardRounded';
import ErrorOutlineRoundedIcon from '@mui/icons-material/ErrorOutlineRounded';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useSendStreamMessageMutation } from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';
import type { RequestSpec, StreamEvent } from '../../shared/api/types';
import { formatJson } from '../../shared/lib/json';
import { monoFamily } from '../../shared/theme/themePrimitives';
import { panelSx } from '../../shared/ui/panel';
import { useNotify } from '../../shared/ui/useNotify';
import { useVariableHints } from '../environments/useVariableHints';
import { editorFrameSx } from '../requests/editorFrame';
import type { TabStream } from './streamsSlice';

const CodeEditor = lazy(() => import('../../shared/ui/CodeEditor'));
const ICONS = {
  sent: ArrowUpwardRoundedIcon,
  received: ArrowDownwardRoundedIcon,
  error: ErrorOutlineRoundedIcon,
  open: InfoOutlinedIcon,
  closed: InfoOutlinedIcon,
};

type Props = {
  stream: TabStream | undefined;
  spec: RequestSpec;
  oneMessage: boolean;
  onMessageChange: (text: string) => void;
  /** Connects again, asking for what came after this event. */
  onResume: (lastId: string) => void;
};

export default function StreamPanel(props: Props) {
  const { stream, spec, oneMessage, onMessageChange, onResume } = props;
  const { t } = useTranslation();
  const { notifyError } = useNotify();
  const hints = useVariableHints();
  const [send] = useSendStreamMessageMutation();
  const log = useRef<HTMLOListElement>(null);
  const count = stream?.events.at(-1)?.index;
  // The list follows new messages until the reader scrolls up.
  const follows = useRef(true);
  useLayoutEffect(() => {
    const list = log.current;
    if (count === undefined) follows.current = true;
    else if (list && follows.current) list.scrollTop = list.scrollHeight;
  }, [count]);
  const handleScroll = () => {
    const list = log.current;
    if (list) follows.current = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  };

  const live = !!stream && !stream.closed;
  const canSend = live && stream.canSend && !!stream.id;
  const writes = spec.protocol !== 'http';
  const lastId = stream?.closed ? stream.events.findLast((event) => event.id)?.id : undefined;
  const deliver = (message: { text?: string; end?: boolean }) => {
    if (stream?.id)
      send({ id: stream.id, ...message })
        .unwrap()
        .catch(notifyError);
  };
  const status = !stream
    ? t('streams.idle')
    : stream.closed
      ? t('streams.closed')
      : stream.id
        ? t('streams.open')
        : t('streams.connecting');

  return (
    <Stack
      component="section"
      aria-label={t('streams.title')}
      sx={[panelSx, { height: '100%', p: 1.5, gap: 1, minHeight: 0 }]}
    >
      <Stack direction="row" sx={{ gap: 1, alignItems: 'center', justifyContent: 'space-between' }}>
        <Typography role="status" variant="body2" sx={{ color: 'text.secondary' }}>
          {status}
        </Typography>
        {lastId && (
          <Button size="small" onClick={() => onResume(lastId)}>
            {t('streams.resume', { id: lastId })}
          </Button>
        )}
      </Stack>
      {stream?.error !== undefined && stream.error !== null && (
        <Alert severity="error">{errorText(t, stream.error)}</Alert>
      )}
      <Box
        component="ol"
        ref={log}
        onScroll={handleScroll}
        aria-label={t('streams.messages')}
        aria-live="polite"
        tabIndex={0}
        sx={{ listStyle: 'none', m: 0, p: 0, flexGrow: 1, minHeight: 80, overflow: 'auto' }}
      >
        {stream?.events.map((event) =>
          event.event ? (
            <ServerEvent key={event.index} event={event} />
          ) : (
            <Message key={event.index} event={event} />
          ),
        )}
      </Box>
      {writes && (
        <>
          <Typography variant="body2" aria-hidden="true">
            {t('streams.message')}
          </Typography>
          <Box sx={[editorFrameSx, { height: 110, flexShrink: 0 }]}>
            <Suspense fallback={null}>
              <CodeEditor
                value={spec.body.text}
                label={t('streams.message')}
                language={spec.protocol === 'grpc' ? 'json' : 'text'}
                variables={hints}
                onChange={onMessageChange}
              />
            </Suspense>
          </Box>
          <Stack
            direction="row"
            sx={{ gap: 1, flexWrap: 'wrap', display: oneMessage ? 'none' : 'flex' }}
          >
            <Button
              variant="contained"
              disabled={!canSend}
              onClick={() => deliver({ text: spec.body.text })}
            >
              {t('requests.send')}
            </Button>
            {spec.protocol === 'grpc' && (
              <Button disabled={!canSend} onClick={() => deliver({ end: true })}>
                {t('streams.end')}
              </Button>
            )}
          </Stack>
        </>
      )}
    </Stack>
  );
}

const Message = memo(function Message({ event }: { event: StreamEvent }) {
  const { t } = useTranslation();
  const Icon = ICONS[event.kind];
  return (
    <Stack component="li" direction="row" sx={{ gap: 1, py: 0.5, alignItems: 'flex-start' }}>
      <Icon
        titleAccess={t(`streams.kind_${event.kind}`)}
        color={event.kind === 'error' ? 'error' : event.kind === 'received' ? 'primary' : 'action'}
        sx={{ fontSize: 18, mt: '2px' }}
      />
      <Box
        component="pre"
        sx={{
          m: 0,
          flexGrow: 1,
          minWidth: 0,
          fontFamily: monoFamily,
          fontSize: 13,
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
        }}
      >
        {event.text || t(`streams.kind_${event.kind}`)}
      </Box>
      <Typography variant="caption" sx={{ color: 'text.secondary', flexShrink: 0 }}>
        {new Date(event.time * 1000).toLocaleTimeString()}
      </Typography>
    </Stack>
  );
});

/** A server-sent event as a message in a chat: who, when, and what it says. */
const ServerEvent = memo(function ServerEvent({ event }: { event: StreamEvent }) {
  return (
    <Box
      component="li"
      sx={{
        width: 'fit-content',
        maxWidth: 'min(720px, 100%)',
        my: 0.75,
        px: 1.5,
        py: 1,
        borderRadius: 3,
        borderBottomLeftRadius: 4,
        bgcolor: 'action.hover',
      }}
    >
      <Stack direction="row" sx={{ gap: 1.5, alignItems: 'baseline' }}>
        <Typography variant="body2" sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>
          {event.event}
        </Typography>
        <Typography variant="caption" sx={{ color: 'text.secondary', ml: 'auto', flexShrink: 0 }}>
          {event.id && `id ${event.id}, `}
          {new Date(event.time * 1000).toLocaleTimeString()}
        </Typography>
      </Stack>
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
        {formatJson(event.text) ?? event.text}
      </Box>
    </Box>
  );
});
