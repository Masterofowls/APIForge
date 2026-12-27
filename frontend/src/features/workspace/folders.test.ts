import { expect, it } from 'vitest';
import type { Collection } from '../../shared/api/types';
import { folderKey, foldersOf, isInside, joinPath, treeRows } from './folders';

const request = (name: string, folder: string | null) => ({
  id: name,
  collection_id: 'c',
  name,
  method: 'GET',
  folder,
});
const collection: Collection = {
  id: 'c',
  project_id: 'p',
  name: 'Orders',
  auth: null,
  color: null,
  icon: null,
  folders: ['Empty'],
  requests: [request('root', null), request('deep', 'A/B')],
};

it('shows subfolders before requests and hides what is collapsed', () => {
  expect(foldersOf(collection)).toEqual(['Empty', 'A', 'A/B']);
  const names = (collapsed: string[]) =>
    treeRows(collection, new Set(collapsed)).map((row) =>
      row.kind === 'folder' ? `${row.name}/` : row.request.name,
    );
  expect(names([])).toEqual(['Empty/', 'A/', 'B/', 'deep', 'root']);
  expect(names([folderKey('c', 'A')])).toEqual(['Empty/', 'A/', 'root']);
  expect(joinPath('', 'x')).toBe('x');
  expect(isInside('A/B', 'A')).toBe(true);
  expect(isInside('AB', 'A')).toBe(false);
});
