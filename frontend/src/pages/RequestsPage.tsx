import { useCallback, useEffect, useRef, useState } from 'react';
import HorizontalSplitRoundedIcon from '@mui/icons-material/HorizontalSplitRounded';
import VerticalSplitRoundedIcon from '@mui/icons-material/VerticalSplitRounded';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useAppDispatch, useAppSelector } from '../app/store';
import { useEnvironment } from '../features/environments/useEnvironment';
import RequestBar from '../features/requests/RequestBar';
import RequestEditor, { type RequestSection } from '../features/requests/RequestEditor';
import RequestTabs from '../features/requests/RequestTabs';
import ResponsePanel, { type ResponseSection } from '../features/requests/ResponsePanel';
import SaveDialog from '../features/requests/SaveDialog';
import { sendRequest } from '../features/requests/resultsSlice';
import { emptyAuth, emptyRow, emptySpec, nameFromUrl } from '../features/requests/spec';
import { useCopyCurl } from '../features/requests/useCopyCurl';
import {
  draftChanged,
  draftCreated,
  isDirty,
  tabActivated,
  tabClosed,
  tabMoved,
  tabSaved,
  workspaceOpened,
  type RequestTab,
} from '../features/requests/workspaceSlice';
import { isStreaming, takesOneMessage } from '../features/streams/protocol';
import StreamPanel from '../features/streams/StreamPanel';
import { connectStream, disconnectStream } from '../features/streams/streamsSlice';
import CollectionsPanel from '../features/workspace/CollectionsPanel';
import { useProject } from '../features/workspace/useProject';
import { useUpdateRequestMutation } from '../shared/api/api';
import type { MenuAction } from '../shared/ui/ActionsMenu';
import ConfirmDialog from '../shared/ui/ConfirmDialog';
import EmptyState from '../shared/ui/EmptyState';
import { appearSx } from '../shared/ui/motion';
import { panelSx } from '../shared/ui/panel';
import SplitView from '../shared/ui/SplitView';
import { visuallyHidden } from '../shared/ui/tones';
import { useNotify } from '../shared/ui/useNotify';

const LAYOUT_KEY = 'apiforge.response-below';

const fillSx = { height: '100%', display: 'grid', minHeight: 0 };

export default function RequestsPage() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { notify, notifyError } = useNotify();
  const project = useProject();
  const { selected: environment } = useEnvironment();
  const allTabs = useAppSelector((state) => state.workspace.tabs);
  const activeId = useAppSelector((state) => state.workspace.activeTabs[project.id] ?? null);
  const tabs = allTabs.filter((tab) => tab.projectId === project.id);
  const active = tabs.find((tab) => tab.id === activeId) ?? null;
  const result = useAppSelector((state) => (active ? state.results[active.id] : undefined));
  const stream = useAppSelector((state) => (active ? state.streams[active.id] : undefined));
  const [updateRequest] = useUpdateRequestMutation();
  const [saving, setSaving] = useState<RequestTab | null>(null);
  const [closing, setClosing] = useState<RequestTab[] | null>(null);
  const [requestSections, setRequestSections] = useState<Record<string, RequestSection>>({});
  const [responseSections, setResponseSections] = useState<Record<string, ResponseSection>>({});
  const navigate = useNavigate();
  const copyCurl = useCopyCurl();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const wide = useMediaQuery('(min-width: 1280px)');
  const [below, setBelow] = useState(() => localStorage.getItem(LAYOUT_KEY) === 'true');
  const running = useRef(new Map<string, { abort: () => void }>());

  useEffect(() => {
    dispatch(workspaceOpened(project.id));
  }, [dispatch, project.id]);

  const streaming = active !== null && isStreaming(active.draft, project.id);
  const live = !!stream && !stream.closed;

  function disconnect() {
    if (active) void dispatch(disconnectStream(active.id));
  }

  function handleSend() {
    if (!active || result?.pending || !active.draft.url.trim()) return;
    if (streaming) {
      if (!live)
        void dispatch(connectStream({ tab: active, environmentId: environment?.id ?? null }));
      return;
    }
    const { id } = active;
    const call = dispatch(sendRequest({ tab: active, environmentId: environment?.id ?? null }));
    running.current.set(id, call);
  }

  /** The header goes with this connection only; the request stays as it was. */
  function resume(lastId: string) {
    if (!active) return;
    const { draft } = active;
    const others = draft.headers.filter((row) => row.key.trim().toLowerCase() !== 'last-event-id');
    const header = { ...emptyRow(), key: 'Last-Event-ID', value: lastId };
    const tab = { ...active, draft: { ...draft, headers: [...others, header] } };
    void dispatch(connectStream({ tab, environmentId: environment?.id ?? null }));
  }

  async function handleSave(tab = active) {
    if (!tab) return;
    if (!tab.requestId) {
      setSaving(tab);
      return;
    }
    if (!isDirty(tab)) return;
    const { id: tabId, requestId, draft: sent } = tab;
    try {
      const request = await updateRequest({ id: requestId, spec: sent }).unwrap();
      dispatch(tabSaved({ tabId, sent, request }));
      notify(t('common.saved'));
    } catch (error) {
      notifyError(error);
    }
  }

  function toggleLayout() {
    localStorage.setItem(LAYOUT_KEY, String(!below));
    setBelow(!below);
  }

  function closeTab(tab: RequestTab) {
    running.current.get(tab.id)?.abort();
    running.current.delete(tab.id);
    void dispatch(disconnectStream(tab.id));
    dispatch(tabClosed(tab.id));
  }

  function requestClose(list: RequestTab[]) {
    if (list.some(isDirty)) setClosing(list);
    else list.forEach(closeTab);
  }

  function tabActions(tab: RequestTab): MenuAction[] {
    const others = tabs.filter((item) => item.id !== tab.id);
    return [
      {
        label: t('common.save'),
        disabled: !isDirty(tab) && !!tab.requestId,
        onSelect: () => void handleSave(tab),
      },
      {
        label: t('common.duplicate'),
        onSelect: () =>
          dispatch(
            draftCreated(project.id, {
              name: tab.name,
              spec: tab.draft,
              collectionId: tab.collectionId ?? undefined,
            }),
          ),
      },
      {
        label: t('requests.copy_curl'),
        disabled: !tab.draft.url.trim(),
        onSelect: () => void copyCurl(tab.draft, tab.collectionId),
      },
      { label: t('common.close'), onSelect: () => requestClose([tab]) },
      {
        label: t('requests.close_others'),
        disabled: others.length === 0,
        onSelect: () => requestClose(others),
      },
      { label: t('requests.close_all'), onSelect: () => requestClose(tabs) },
    ];
  }

  /** A link to the same server keeps the headers and the authorization, others must not get them. */
  function openLink(url: string) {
    if (!active) return;
    const origin = (address: string) => (URL.canParse(address) ? new URL(address).origin : null);
    const sameServer = origin(url) !== null && origin(url) === origin(result?.result?.url ?? '');
    const { auth, headers, options } = active.draft;
    dispatch(
      draftCreated(project.id, {
        name: nameFromUrl(url),
        collectionId: sameServer ? (active.collectionId ?? undefined) : undefined,
        spec: {
          ...emptySpec(),
          url,
          ...(sameServer ? { auth, headers, options } : { auth: emptyAuth('none') }),
        },
      }),
    );
  }

  const unsaved = closing?.filter(isDirty) ?? [];

  function newTab() {
    dispatch(draftCreated(project.id));
  }

  function closeActive() {
    if (active) requestClose([active]);
  }

  function stepTab(step: number) {
    if (tabs.length < 2 || !active) return;
    const index = tabs.findIndex((tab) => tab.id === active.id);
    const next = tabs[(index + step + tabs.length) % tabs.length];
    dispatch(tabActivated({ projectId: project.id, tabId: next.id }));
  }

  const actions = { handleSend, handleSave, openLink, newTab, closeActive, stepTab };
  const latest = useRef(actions);
  useEffect(() => {
    latest.current = actions;
  });
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      // Keys typed into the terminal belong to the shell.
      if ((event.target as Element).closest?.('.xterm')) return;
      if (!(event.ctrlKey || event.metaKey)) return;
      const insideDialog = document.querySelector('[role="dialog"]') !== null;
      if (event.key === 'Enter' && !insideDialog) {
        event.preventDefault();
        event.stopPropagation();
        latest.current.handleSend();
      } else if (event.code === 'KeyS') {
        event.preventDefault();
        if (!insideDialog) void latest.current.handleSave();
      } else if (!insideDialog && (event.code === 'KeyT' || event.code === 'KeyW')) {
        event.preventDefault();
        if (event.code === 'KeyT') latest.current.newTab();
        else latest.current.closeActive();
      } else if (!insideDialog && event.key === 'Tab') {
        event.preventDefault();
        latest.current.stepTab(event.shiftKey ? -1 : 1);
      }
    }
    // The capture phase runs before the code editor, which also binds Ctrl+Enter.
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, []);

  const handleOpenLink = useCallback((url: string) => latest.current.openLink(url), []);

  return (
    <Box sx={{ display: 'flex', gap: 1, height: '100%', minHeight: 0 }}>
      <Typography component="h1" sx={visuallyHidden}>
        {t('nav.requests')}
      </Typography>
      <Box sx={[panelSx, { display: { xs: 'none', lg: 'block' }, width: 272, flexShrink: 0 }]}>
        <CollectionsPanel />
      </Box>
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        slotProps={{ paper: { sx: { width: 300, maxWidth: '85vw' } } }}
        sx={{ display: { lg: 'none' } }}
      >
        <CollectionsPanel onOpen={() => setDrawerOpen(false)} />
      </Drawer>
      <Stack sx={{ flexGrow: 1, minWidth: 0, gap: 1 }}>
        <Stack
          direction="row"
          sx={{
            flexWrap: { xs: 'wrap', sm: 'nowrap' },
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1,
          }}
        >
          <Button
            size="small"
            onClick={() => setDrawerOpen(true)}
            sx={{ display: { lg: 'none' }, flexShrink: 0 }}
          >
            {t('collections.title')}
          </Button>
          <Box
            sx={{
              minWidth: 0,
              flexGrow: 1,
              order: { xs: 1, sm: 0 },
              flexBasis: { xs: '100%', sm: 'auto' },
            }}
          >
            <RequestTabs
              tabs={tabs}
              activeId={active?.id ?? null}
              onSelect={(tabId) => dispatch(tabActivated({ projectId: project.id, tabId }))}
              onClose={(tab) => requestClose([tab])}
              onMove={(tabId, overId) => dispatch(tabMoved({ tabId, overId }))}
              actions={tabActions}
              onCreate={() => dispatch(draftCreated(project.id))}
            />
          </Box>
          {wide && active && (
            <IconButton
              size="small"
              aria-label={t(below ? 'response.show_beside' : 'response.show_below')}
              title={t(below ? 'response.show_beside' : 'response.show_below')}
              onClick={toggleLayout}
            >
              {below ? <VerticalSplitRoundedIcon /> : <HorizontalSplitRoundedIcon />}
            </IconButton>
          )}
        </Stack>
        {active ? (
          <>
            <RequestBar
              tab={active}
              connection={live ? 'open' : streaming ? 'closed' : null}
              pending={result?.pending ?? false}
              onSend={handleSend}
              onStop={() => (live ? disconnect() : running.current.get(active.id)?.abort())}
              onSave={() => void handleSave()}
            />
            <SplitView
              label={t('response.resize')}
              columns={wide && !below}
              first={
                <Box key={active.id} sx={[appearSx, fillSx]}>
                  <RequestEditor
                    tab={active}
                    section={requestSections[active.id] ?? 'params'}
                    onSectionChange={(section) =>
                      setRequestSections((current) => ({ ...current, [active.id]: section }))
                    }
                  />
                </Box>
              }
              second={
                <Box key={active.id} sx={[appearSx, fillSx]}>
                  {streaming || stream ? (
                    <StreamPanel
                      stream={stream}
                      onResume={resume}
                      oneMessage={takesOneMessage(active.draft, project.id)}
                      spec={active.draft}
                      onMessageChange={(text) =>
                        dispatch(
                          draftChanged({
                            tabId: active.id,
                            changes: { body: { ...active.draft.body, text } },
                          }),
                        )
                      }
                    />
                  ) : (
                    <ResponsePanel
                      state={result}
                      target={{
                        projectId: project.id,
                        environmentId: environment?.id ?? null,
                        url: active.draft.url,
                      }}
                      section={responseSections[active.id] ?? 'body'}
                      onSectionChange={(section) =>
                        setResponseSections((current) => ({ ...current, [active.id]: section }))
                      }
                      onOpenLink={handleOpenLink}
                      onCompare={(left, right) =>
                        void navigate(`/history/compare?left=${left}&right=${right}`, {
                          viewTransition: true,
                        })
                      }
                    />
                  )}
                </Box>
              }
            />
          </>
        ) : (
          <Box sx={[panelSx, { flexGrow: 1, px: { xs: 2, md: 3 } }]}>
            <EmptyState title={t('requests.empty_title')} text={t('requests.empty_text')}>
              <Button variant="contained" onClick={() => dispatch(draftCreated(project.id))}>
                {t('collections.new_request')}
              </Button>
            </EmptyState>
          </Box>
        )}
      </Stack>
      {saving && (
        <SaveDialog
          tab={saving}
          onClose={() => setSaving(null)}
          onSaved={(request) => {
            dispatch(tabSaved({ tabId: saving.id, sent: saving.draft, request }));
            notify(t('common.saved'));
          }}
        />
      )}
      {closing && (
        <ConfirmDialog
          title={t('requests.discard_title')}
          text={
            unsaved.length === 1
              ? t('requests.discard_text', { name: unsaved[0].name || t('requests.untitled') })
              : t('requests.discard_many', { count: unsaved.length })
          }
          confirmLabel={t('requests.discard')}
          onClose={() => setClosing(null)}
          onConfirm={() => closing.forEach(closeTab)}
        />
      )}
    </Box>
  );
}
