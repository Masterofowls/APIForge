import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { useDispatch, useSelector } from 'react-redux';
import results from '../features/requests/resultsSlice';
import streams from '../features/streams/streamsSlice';
import workspace, { type WorkspaceState } from '../features/requests/workspaceSlice';
import { api } from '../shared/api/api';
import notice from '../shared/ui/noticeSlice';
import { saveWorkspace } from './persistence';

const reducer = combineReducers({
  workspace,
  results,
  streams,
  notice,
  [api.reducerPath]: api.reducer,
});

export function setupStore(preloaded?: { workspace: WorkspaceState }) {
  return configureStore({
    reducer,
    preloadedState: preloaded,
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({
        // Response bodies reach 5 MB; walking them after every action freezes development builds.
        immutableCheck: { ignoredPaths: ['results', 'api'] },
        serializableCheck: { ignoredPaths: ['results', 'api'], ignoreActions: true },
      }).concat(api.middleware),
  });
}

export type AppStore = ReturnType<typeof setupStore>;
export type RootState = ReturnType<typeof reducer>;
export type AppDispatch = AppStore['dispatch'];
export const useAppDispatch = useDispatch.withTypes<AppDispatch>();
export const useAppSelector = useSelector.withTypes<RootState>();

/** Saves tabs shortly after an edit and again when the window closes. */
export function persistWorkspace(store: AppStore): void {
  let last = store.getState().workspace;
  let timer: ReturnType<typeof setTimeout> | undefined;
  store.subscribe(() => {
    const { workspace: current } = store.getState();
    if (current === last) return;
    last = current;
    clearTimeout(timer);
    timer = setTimeout(() => saveWorkspace(last), 400);
  });
  window.addEventListener('pagehide', () => saveWorkspace(last));
}
