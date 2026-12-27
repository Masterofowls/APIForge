import { describe, expect, it } from 'vitest';
import type { SavedRequest } from '../../shared/api/types';
import { emptySpec, missingVariables } from './spec';
import reducer, {
  draftChanged,
  draftCreated,
  initialWorkspace,
  isDirty,
  projectRemoved,
  requestOpened,
  requestsRemoved,
  tabClosed,
  tabMoved,
  tabSaved,
  variableRenamed,
} from './workspaceSlice';

const request = (id: string, url = 'http://x'): SavedRequest => ({
  id,
  collection_id: 'c',
  folder: null,
  name: id,
  method: 'GET',
  spec: { ...emptySpec(), url },
});

const opened = (...ids: string[]) =>
  ids.reduce((state, id) => reducer(state, requestOpened('p', request(id))), initialWorkspace);

describe('request tabs', () => {
  it('opens a request once and activates it again', () => {
    const state = reducer(opened('a', 'b'), requestOpened('p', request('a')));
    expect(state.tabs).toHaveLength(2);
    expect(state.activeTabs.p).toBe(state.tabs[0].id);
  });

  it('activates the neighbour after closing', () => {
    let state = opened('a', 'b');
    state = reducer(state, tabClosed(state.tabs[1].id));
    expect(state.activeTabs.p).toBe(state.tabs[0].id);
    state = reducer(state, tabClosed(state.tabs[0].id));
    expect(state.activeTabs.p).toBeNull();
  });

  it('tracks unsaved changes', () => {
    let state = opened('a');
    const tabId = state.tabs[0].id;
    expect(isDirty(state.tabs[0])).toBe(false);
    state = reducer(state, draftChanged({ tabId, changes: { url: 'http://y' } }));
    expect(isDirty(state.tabs[0])).toBe(true);
    state = reducer(state, draftChanged({ tabId, changes: { url: 'http://x' } }));
    expect(isDirty(state.tabs[0])).toBe(false);
  });

  it('keeps edits made while the request was being saved', () => {
    let state = opened('a');
    const tabId = state.tabs[0].id;
    const sent = { ...emptySpec(), url: 'http://sent' };
    state = reducer(state, draftChanged({ tabId, changes: { url: 'http://later' } }));
    state = reducer(state, tabSaved({ tabId, sent, request: request('a', 'http://sent') }));
    expect(state.tabs[0].draft.url).toBe('http://later');
    expect(isDirty(state.tabs[0])).toBe(true);
  });

  it('turns tabs of deleted requests into drafts', () => {
    const state = reducer(opened('a'), requestsRemoved(['a']));
    expect(state.tabs[0]).toMatchObject({ requestId: null, saved: null });
    expect(isDirty(state.tabs[0])).toBe(true);
  });

  it('drops tabs together with their project', () => {
    const state = reducer(reducer(opened('a'), draftCreated('q')), projectRemoved('p'));
    expect(state.tabs.map((tab) => tab.projectId)).toEqual(['q']);
  });
});

it('finds unknown variables once', () => {
  expect(missingVariables('{{base}}/{{ id }}/{{id}}/{{город}}', new Set(['base']))).toEqual([
    'id',
    'город',
  ]);
});

it('moves a tab and renames a variable only in its project', () => {
  let state = initialWorkspace;
  for (const [project, name] of [
    ['p', 'a'],
    ['p', 'b'],
    ['q', 'c'],
  ]) {
    state = reducer(state, draftCreated(project, { name, spec: { ...emptySpec(), url: '{{x}}' } }));
  }
  const [a, b] = state.tabs;
  state = reducer(state, tabMoved({ tabId: a.id, overId: b.id }));
  state = reducer(state, variableRenamed({ projectId: 'p', oldKey: 'x', newKey: 'y' }));
  expect(state.tabs.map((tab) => [tab.name, tab.draft.url])).toEqual([
    ['b', '{{y}}'],
    ['a', '{{y}}'],
    ['c', '{{x}}'],
  ]);
});
