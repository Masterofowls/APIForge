import type { Collection, RequestSummary } from '../../shared/api/types';

export const parentPath = (path: string) => path.slice(0, Math.max(path.lastIndexOf('/'), 0));
export const folderName = (path: string) => path.slice(path.lastIndexOf('/') + 1);
export const joinPath = (parent: string, name: string) => (parent ? `${parent}/${name}` : name);
export const isInside = (folder: string | null, path: string) =>
  folder === path || (folder?.startsWith(`${path}/`) ?? false);

/** Droppable like a request, so a request can be dragged onto a folder. */
export const folderKey = (collectionId: string, path: string) =>
  `request:folder:${collectionId}:${path}`;

/** Every folder of a collection together with those above it, parents first. */
export function foldersOf(collection: Collection | undefined): string[] {
  const found = new Set<string>();
  const used = collection?.requests.map((item) => item.folder ?? '') ?? [];
  for (const path of [...(collection?.folders ?? []), ...used]) {
    const parts = path ? path.split('/') : [];
    parts.forEach((_, index) => found.add(parts.slice(0, index + 1).join('/')));
  }
  return [...found];
}

export type TreeRow =
  | { kind: 'folder'; path: string; name: string; depth: number }
  | { kind: 'request'; request: RequestSummary; depth: number };

/** What the tree shows: in every folder the subfolders come first, then the requests. */
export function treeRows(collection: Collection, collapsed: ReadonlySet<string>): TreeRow[] {
  const folders = foldersOf(collection);
  const rows: TreeRow[] = [];
  function walk(parent: string, depth: number) {
    for (const path of folders.filter((item) => parentPath(item) === parent)) {
      rows.push({ kind: 'folder', path, name: folderName(path), depth });
      if (!collapsed.has(folderKey(collection.id, path))) walk(path, depth + 1);
    }
    for (const request of collection.requests) {
      if ((request.folder ?? '') === parent) rows.push({ kind: 'request', request, depth });
    }
  }
  walk('', 0);
  return rows;
}
