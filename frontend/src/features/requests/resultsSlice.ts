import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { api } from '../../shared/api/api';
import type { ExecutionResult } from '../../shared/api/types';
import { tabClosed, type RequestTab } from './workspaceSlice';

export type TabResult = {
  requestId: string;
  /** The answer before this one, for comparison. */
  previousId: string | null;
  pending: boolean;
  result: ExecutionResult | null;
  error: unknown;
};

export const sendRequest = createAsyncThunk<
  ExecutionResult,
  { tab: RequestTab; environmentId: string | null }
>('results/send', async ({ tab, environmentId }, { dispatch, signal, rejectWithValue }) => {
  const call = dispatch(
    api.endpoints.execute.initiate(
      {
        project_id: tab.projectId,
        environment_id: environmentId,
        collection_id: tab.collectionId,
        request_name: tab.name,
        spec: tab.draft,
      },
      { track: false },
    ),
  );
  signal.addEventListener('abort', () => call.abort());
  try {
    return await call.unwrap();
  } catch (error) {
    return rejectWithValue(error);
  }
});

const resultsSlice = createSlice({
  name: 'results',
  initialState: {} as Record<string, TabResult>,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(sendRequest.pending, (state, { meta }) => {
        const { id } = meta.arg.tab;
        const last = state[id];
        state[id] = {
          requestId: meta.requestId,
          previousId: last?.result?.history_id ?? last?.previousId ?? null,
          pending: true,
          result: null,
          error: null,
        };
      })
      .addCase(sendRequest.fulfilled, (state, { meta, payload }) => {
        const entry = state[meta.arg.tab.id];
        if (entry?.requestId !== meta.requestId) return;
        entry.pending = false;
        entry.result = payload;
      })
      .addCase(sendRequest.rejected, (state, { meta, payload }) => {
        const entry = state[meta.arg.tab.id];
        if (entry?.requestId !== meta.requestId) return;
        if (meta.aborted) delete state[meta.arg.tab.id];
        else {
          entry.pending = false;
          entry.error = payload ?? {};
        }
      })
      .addCase(tabClosed, (state, { payload }) => {
        delete state[payload];
      });
  },
});

export default resultsSlice.reducer;
