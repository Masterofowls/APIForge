import { completeSpec } from '../features/requests/spec';
import {
  initialWorkspace,
  type RequestTab,
  type WorkspaceState,
} from '../features/requests/workspaceSlice';

const STORAGE_KEY = 'apiforge.workspace.v1';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasSpecShape = (value: unknown) =>
  isRecord(value) &&
  typeof value.url === 'string' &&
  isRecord(value.body) &&
  isRecord(value.auth) &&
  isRecord(value.options) &&
  ['params', 'headers', 'assertions'].every((key) => Array.isArray(value[key]));

const isTab = (value: unknown): value is RequestTab =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  typeof value.projectId === 'string' &&
  hasSpecShape(value.draft) &&
  (value.saved === null || hasSpecShape(value.saved));

export function loadWorkspace(): WorkspaceState {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (
      isRecord(stored) &&
      isRecord(stored.environments) &&
      isRecord(stored.activeTabs) &&
      Array.isArray(stored.tabs)
    ) {
      const tabs = stored.tabs.filter(isTab).map((tab) => ({
        ...tab,
        draft: completeSpec(tab.draft),
        saved: tab.saved && completeSpec(tab.saved),
      }));
      return { ...(stored as WorkspaceState), tabs };
    }
  } catch (error) {
    console.warn('[workspace] stored tabs are unreadable', error);
  }
  return initialWorkspace;
}

export function saveWorkspace(state: WorkspaceState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    console.warn('[workspace] tabs do not fit into storage', error);
  }
}
