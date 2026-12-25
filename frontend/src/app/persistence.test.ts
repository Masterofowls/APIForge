import { expect, it, vi } from 'vitest';
import reducer, { draftCreated, initialWorkspace } from '../features/requests/workspaceSlice';
import { loadWorkspace, saveWorkspace } from './persistence';

it('restores saved tabs', () => {
  const state = reducer(initialWorkspace, draftCreated('p', { name: 'Черновик' }));
  saveWorkspace(state);
  expect(loadWorkspace()).toEqual(state);
});

it('ignores damaged data', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  localStorage.setItem('apiforge.workspace.v1', '{broken');
  expect(loadWorkspace()).toEqual(initialWorkspace);
  const damaged = { ...initialWorkspace, tabs: [{ id: 'x', projectId: 'p', draft: {} }] };
  localStorage.setItem('apiforge.workspace.v1', JSON.stringify(damaged));
  expect(loadWorkspace().tabs).toEqual([]);
});

it('keeps drafts saved by an older version', () => {
  const state = reducer(initialWorkspace, draftCreated('p', { name: 'Старый' }));
  const stored = JSON.parse(JSON.stringify(state));
  delete stored.tabs[0].draft.path_params;
  delete stored.tabs[0].draft.body.variables;
  localStorage.setItem('apiforge.workspace.v1', JSON.stringify(stored));
  expect(loadWorkspace()).toEqual(state);
});
