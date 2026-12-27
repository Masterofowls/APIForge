import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { RequestSpec, SavedRequest } from '../../shared/api/types';
import { emptySpec, renameVariable } from './spec';

export type RequestTab = {
  id: string;
  projectId: string;
  requestId: string | null;
  collectionId: string | null;
  /** Where a new request is going to be saved. */
  folder?: string;
  name: string;
  saved: RequestSpec | null;
  draft: RequestSpec;
};

export type WorkspaceState = {
  projectId: string | null;
  environments: Record<string, string | null>;
  activeTabs: Record<string, string | null>;
  tabs: RequestTab[];
};

export const initialWorkspace: WorkspaceState = {
  projectId: null,
  environments: {},
  activeTabs: {},
  tabs: [],
};

const sameSpec = (left: RequestSpec | null, right: RequestSpec | null) =>
  JSON.stringify(left) === JSON.stringify(right);

export const isDirty = (tab: RequestTab) =>
  !sameSpec(tab.draft, tab.saved ?? (tab.requestId ? null : emptySpec()));

const workspaceSlice = createSlice({
  name: 'workspace',
  initialState: initialWorkspace,
  reducers: {
    projectSelected(state, { payload }: PayloadAction<string | null>) {
      state.projectId = payload;
    },
    projectRemoved(state, { payload }: PayloadAction<string>) {
      state.tabs = state.tabs.filter((tab) => tab.projectId !== payload);
      delete state.environments[payload];
      delete state.activeTabs[payload];
      if (state.projectId === payload) state.projectId = null;
    },
    environmentSelected(
      state,
      { payload }: PayloadAction<{ projectId: string; environmentId: string | null }>,
    ) {
      state.environments[payload.projectId] = payload.environmentId;
    },
    requestOpened: {
      prepare: (projectId: string, request: SavedRequest) => ({
        payload: { tabId: crypto.randomUUID(), projectId, request },
      }),
      reducer(
        state,
        { payload }: PayloadAction<{ tabId: string; projectId: string; request: SavedRequest }>,
      ) {
        const { tabId, projectId, request } = payload;
        const existing = state.tabs.find((tab) => tab.requestId === request.id);
        if (!existing) {
          state.tabs.push({
            id: tabId,
            projectId,
            requestId: request.id,
            collectionId: request.collection_id,
            name: request.name,
            saved: request.spec,
            draft: request.spec,
          });
        }
        state.activeTabs[projectId] = existing?.id ?? tabId;
      },
    },
    draftCreated: {
      prepare: (
        projectId: string,
        options: {
          collectionId?: string;
          folder?: string;
          name?: string;
          spec?: RequestSpec;
        } = {},
      ) => ({ payload: { tabId: crypto.randomUUID(), projectId, ...options } }),
      reducer(
        state,
        {
          payload,
        }: PayloadAction<{
          tabId: string;
          projectId: string;
          collectionId?: string;
          folder?: string;
          name?: string;
          spec?: RequestSpec;
        }>,
      ) {
        state.tabs.push({
          id: payload.tabId,
          projectId: payload.projectId,
          requestId: null,
          collectionId: payload.collectionId ?? null,
          folder: payload.folder,
          name: payload.name ?? '',
          saved: null,
          draft: payload.spec ?? emptySpec(),
        });
        state.activeTabs[payload.projectId] = payload.tabId;
      },
    },
    /** A project that was never opened starts with an empty request instead of an empty screen. */
    workspaceOpened: {
      prepare: (projectId: string) => ({ payload: { tabId: crypto.randomUUID(), projectId } }),
      reducer(state, { payload }: PayloadAction<{ tabId: string; projectId: string }>) {
        const { tabId, projectId } = payload;
        if (state.activeTabs[projectId] !== undefined) return;
        state.tabs.push({
          id: tabId,
          projectId,
          requestId: null,
          collectionId: null,
          name: '',
          saved: null,
          draft: emptySpec(),
        });
        state.activeTabs[projectId] = tabId;
      },
    },
    draftChanged(
      state,
      { payload }: PayloadAction<{ tabId: string; changes: Partial<RequestSpec> }>,
    ) {
      const tab = state.tabs.find((item) => item.id === payload.tabId);
      if (tab) Object.assign(tab.draft, payload.changes);
    },
    tabActivated(state, { payload }: PayloadAction<{ projectId: string; tabId: string }>) {
      state.activeTabs[payload.projectId] = payload.tabId;
    },
    tabClosed(state, { payload }: PayloadAction<string>) {
      const closed = state.tabs.find((tab) => tab.id === payload);
      if (!closed) return;
      const siblings = state.tabs.filter((tab) => tab.projectId === closed.projectId);
      const index = siblings.findIndex((tab) => tab.id === payload);
      state.tabs = state.tabs.filter((tab) => tab.id !== payload);
      if (state.activeTabs[closed.projectId] === payload) {
        const next = siblings[index + 1] ?? siblings[index - 1];
        state.activeTabs[closed.projectId] = next?.id ?? null;
      }
    },
    /** `sent` is the draft at the moment of saving: later edits must survive the response. */
    tabSaved(
      state,
      { payload }: PayloadAction<{ tabId: string; sent: RequestSpec; request: SavedRequest }>,
    ) {
      const tab = state.tabs.find((item) => item.id === payload.tabId);
      if (!tab) return;
      const { request } = payload;
      if (sameSpec(tab.draft, payload.sent)) tab.draft = request.spec;
      tab.saved = request.spec;
      tab.requestId = request.id;
      tab.collectionId = request.collection_id;
      tab.name = request.name;
    },
    tabMoved(state, { payload }: PayloadAction<{ tabId: string; overId: string }>) {
      const from = state.tabs.findIndex((tab) => tab.id === payload.tabId);
      const to = state.tabs.findIndex((tab) => tab.id === payload.overId);
      if (from >= 0 && to >= 0) state.tabs.splice(to, 0, ...state.tabs.splice(from, 1));
    },
    requestMoved(state, { payload }: PayloadAction<{ id: string; collectionId: string }>) {
      const tab = state.tabs.find((item) => item.requestId === payload.id);
      if (tab) tab.collectionId = payload.collectionId;
    },
    variableRenamed(
      state,
      { payload }: PayloadAction<{ projectId: string; oldKey: string; newKey: string }>,
    ) {
      for (const tab of state.tabs) {
        if (tab.projectId !== payload.projectId) continue;
        tab.draft = renameVariable(tab.draft, payload.oldKey, payload.newKey);
        tab.saved = tab.saved && renameVariable(tab.saved, payload.oldKey, payload.newKey);
      }
    },
    requestRenamed(state, { payload }: PayloadAction<{ id: string; name: string }>) {
      const tab = state.tabs.find((item) => item.requestId === payload.id);
      if (tab) tab.name = payload.name;
    },
    /** Open tabs stay as unsaved drafts, so deleting a request never loses edits. */
    requestsRemoved(state, { payload }: PayloadAction<string[]>) {
      for (const tab of state.tabs) {
        if (tab.requestId && payload.includes(tab.requestId)) {
          tab.requestId = null;
          tab.collectionId = null;
          tab.saved = null;
        }
      }
    },
  },
});

export const {
  projectSelected,
  projectRemoved,
  environmentSelected,
  requestOpened,
  draftCreated,
  workspaceOpened,
  draftChanged,
  tabActivated,
  tabClosed,
  tabSaved,
  tabMoved,
  requestMoved,
  variableRenamed,
  requestRenamed,
  requestsRemoved,
} = workspaceSlice.actions;
export default workspaceSlice.reducer;
