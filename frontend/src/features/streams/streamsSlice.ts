import { createAsyncThunk, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { api } from '../../shared/api/api';
import type { StreamEvent } from '../../shared/api/types';
import { tabClosed, type RequestTab } from '../requests/workspaceSlice';

const MAX_SHOWN = 500;
const WAIT_SECONDS = 20;
/** A busy feed is drawn a few times a second, not once for every event. */
const PAUSE_MS = 200;

export type TabStream = {
  /** `null` while the connection is being set up. */
  id: string | null;
  attempt: string;
  canSend: boolean;
  events: StreamEvent[];
  closed: boolean;
  error: unknown;
};

type State = Record<string, TabStream>;

const streamsSlice = createSlice({
  name: 'streams',
  initialState: {} as State,
  reducers: {
    connecting(state, { payload }: PayloadAction<{ tabId: string; attempt: string }>) {
      state[payload.tabId] = {
        id: null,
        attempt: payload.attempt,
        canSend: false,
        events: [],
        closed: false,
        error: null,
      };
    },
    connected(state, { payload }: PayloadAction<{ tabId: string; id: string; canSend: boolean }>) {
      const stream = state[payload.tabId];
      if (stream) Object.assign(stream, { id: payload.id, canSend: payload.canSend });
    },
    received(
      state,
      { payload }: PayloadAction<{ tabId: string; events: StreamEvent[]; closed: boolean }>,
    ) {
      const stream = state[payload.tabId];
      if (!stream) return;
      stream.events = [...stream.events, ...payload.events].slice(-MAX_SHOWN);
      stream.closed = payload.closed;
    },
    /** The reading loop sees that the attempt is gone and closes the connection. */
    streamDropped(state, { payload }: PayloadAction<string>) {
      const stream = state[payload];
      if (stream) Object.assign(stream, { closed: true, attempt: '' });
    },
    failed(state, { payload }: PayloadAction<{ tabId: string; error: unknown }>) {
      const stream = state[payload.tabId];
      if (stream) Object.assign(stream, { error: payload.error, closed: true });
    },
  },
  extraReducers: (builder) => {
    builder.addCase(tabClosed, (state, { payload }) => {
      delete state[payload];
    });
  },
});

const { connecting, connected, received, failed } = streamsSlice.actions;
const { streamDropped } = streamsSlice.actions;

/** Opens the connection of a tab and reads it until it closes. */
export const connectStream = createAsyncThunk<
  void,
  { tab: RequestTab; environmentId: string | null },
  { state: { streams: State } }
>('streams/connect', async ({ tab, environmentId }, { dispatch, getState, requestId }) => {
  const tabId = tab.id;
  const current = () => getState().streams[tabId]?.attempt === requestId;
  dispatch(connecting({ tabId, attempt: requestId }));
  let id: string | null = null;
  try {
    const opened = await dispatch(
      api.endpoints.openStream.initiate(
        {
          project_id: tab.projectId,
          environment_id: environmentId,
          collection_id: tab.collectionId,
          spec: tab.draft,
        },
        { track: false },
      ),
    ).unwrap();
    id = opened.id;
    dispatch(connected({ tabId, id, canSend: opened.can_send }));
    let after = 0;
    // The tab may be closed or connected anew while an answer is on its way.
    while (current()) {
      const page = await dispatch(
        api.endpoints.readStream.initiate({ id, after, wait: WAIT_SECONDS }, { track: false }),
      ).unwrap();
      if (!current()) break;
      after = page.events.at(-1)?.index ?? after;
      dispatch(received({ tabId, ...page }));
      if (page.closed) return;
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    }
  } catch (error) {
    if (current()) dispatch(failed({ tabId, error }));
  }
  if (id) await dispatch(api.endpoints.closeStream.initiate(id, { track: false }));
});

/** Closes at once; the reading loop sees that its attempt is gone. */
export const disconnectStream = createAsyncThunk<void, string, { state: { streams: State } }>(
  'streams/disconnect',
  async (tabId, { dispatch, getState }) => {
    const id = getState().streams[tabId]?.id;
    dispatch(streamDropped(tabId));
    if (id) await dispatch(api.endpoints.closeStream.initiate(id, { track: false }));
  },
);

export default streamsSlice.reducer;
