import { useState, type ReactNode } from 'react';
import {
  closestCenter,
  DndContext,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import FolderRoundedIcon from '@mui/icons-material/FolderRounded';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import IconButton from '@mui/material/IconButton';
import Collapse from '@mui/material/Collapse';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import type { Collection, RequestSummary } from '../../shared/api/types';
import ActionsMenu, { type MenuAction } from '../../shared/ui/ActionsMenu';
import { silentDrag } from '../../shared/ui/drag';
import MethodLabel from '../../shared/ui/MethodLabel';
import { DURATION, EASING } from '../../shared/ui/motion';
import { useContextMenu } from '../../shared/ui/useContextMenu';
import { COLLECTION_ICONS, collectionColor } from './collectionStyle';
import { folderKey, foldersOf, treeRows } from './folders';

type Props = {
  collections: Collection[];
  activeRequestId: string | null | undefined;
  collectionActions: (collection: Collection, index: number) => MenuAction[];
  requestActions: (collection: Collection, index: number) => MenuAction[];
  onOpen: (request: RequestSummary) => void;
  onAppearance: (collection: Collection) => void;
  onMoveCollections: (ids: string[]) => void;
  onMoveRequest: (
    request: RequestSummary,
    collectionId: string,
    position: number,
    folder: string,
  ) => void;
  folderActions: (collection: Collection, path: string) => MenuAction[];
};

const collectionKey = (id: string) => `collection:${id}`;
const requestKey = (id: string) => `request:${id}`;

const findTarget: CollisionDetection = (args) => {
  const kind = String(args.active.id).startsWith('collection:') ? 'collection:' : 'request:';
  const sameKind = args.droppableContainers.filter(({ id }) => String(id).startsWith(kind));
  if (kind === 'collection:') return closestCenter({ ...args, droppableContainers: sameKind });
  const under = pointerWithin(args);
  const request = under.find(({ id }) => String(id).startsWith(kind));
  return request ? [request] : under.slice(0, 1);
};

export default function CollectionTree(props: Props) {
  const { collections, onMoveCollections, onMoveRequest } = props;
  const { t } = useTranslation();
  const { openMenu, menu } = useContextMenu();
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [dragged, setDragged] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
  );

  const folderOwner = (item: Collection, key: string | null) =>
    foldersOf(item).find((path) => folderKey(item.id, path) === key);

  function toggle(id: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  const owner = (key: string | null) =>
    collections.find(
      (item) =>
        collectionKey(item.id) === key ||
        folderOwner(item, key) !== undefined ||
        item.requests.some((request) => requestKey(request.id) === key),
    );
  const source = owner(dragged);
  const draggedRequest = source?.requests.find((item) => requestKey(item.id) === dragged);
  // Neighbours in the same collection move aside; in another one a line shows the place.
  const foreign = draggedRequest && target && owner(target) !== source ? target : null;

  function handleDragEnd({ over }: DragEndEvent) {
    setDragged(null);
    setTarget(null);
    if (!over || !source || over.id === dragged) return;
    const overKey = String(over.id);
    const destination = owner(overKey);
    if (!destination) return;
    if (!draggedRequest) {
      const ids = collections.map((item) => item.id);
      onMoveCollections(arrayMove(ids, ids.indexOf(source.id), ids.indexOf(destination.id)));
      return;
    }
    const end = destination.requests.length - (destination === source ? 1 : 0);
    const index = destination.requests.findIndex((item) => requestKey(item.id) === overKey);
    const folder = folderOwner(destination, overKey);
    if (folder !== undefined) {
      onMoveRequest(draggedRequest, destination.id, end, folder);
      return;
    }
    if (index < 0 && destination === source) return;
    onMoveRequest(
      draggedRequest,
      destination.id,
      index < 0 ? end : index,
      destination.requests[index]?.folder ?? '',
    );
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={findTarget}
      accessibility={silentDrag}
      onDragStart={({ active }) => setDragged(String(active.id))}
      onDragOver={({ over }) => setTarget(over ? String(over.id) : null)}
      onDragCancel={() => {
        setDragged(null);
        setTarget(null);
      }}
      onDragEnd={handleDragEnd}
    >
      <SortableContext
        items={collections.map((item) => collectionKey(item.id))}
        strategy={verticalListSortingStrategy}
      >
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
          {collections.map((collection, index) => {
            const key = collectionKey(collection.id);
            const label = `${t('common.actions')}: ${collection.name}`;
            const actions = props.collectionActions(collection, index);
            const movingCollections = dragged !== null && !draggedRequest;
            const expanded = !collapsed.has(collection.id);
            const Icon = COLLECTION_ICONS[collection.icon ?? 'folder'] ?? COLLECTION_ICONS.folder;
            return (
              <SortableItem key={collection.id} id={key} marked={foreign === key}>
                <Stack
                  direction="row"
                  onContextMenu={(event) => openMenu(event, label, actions)}
                  sx={{ alignItems: 'center' }}
                >
                  <IconButton
                    size="small"
                    aria-label={`${t('collections.appearance')}: ${collection.name}`}
                    title={t('collections.appearance')}
                    onClick={() => props.onAppearance(collection)}
                  >
                    <Icon sx={[{ fontSize: 18 }, collectionColor(collection.color)]} />
                  </IconButton>
                  <ButtonBase
                    aria-expanded={expanded}
                    onClick={() => toggle(collection.id)}
                    sx={rowSx}
                  >
                    <Box component="span" sx={[ellipsis, { fontWeight: 500 }]}>
                      {collection.name}
                    </Box>
                    <ExpandMoreRoundedIcon
                      sx={{
                        fontSize: 18,
                        flexShrink: 0,
                        rotate: expanded ? '0deg' : '-90deg',
                        transition: `rotate ${DURATION}ms ${EASING}`,
                      }}
                    />
                  </ButtonBase>
                  <ActionsMenu label={label} actions={actions} />
                </Stack>
                <Collapse in={expanded && !movingCollections} timeout={DURATION} unmountOnExit>
                  {collection.requests.length === 0 && foldersOf(collection).length === 0 ? (
                    <Typography variant="body2" sx={{ pl: 4, py: 0.5, color: 'text.secondary' }}>
                      {t('collections.no_requests')}
                    </Typography>
                  ) : (
                    <SortableContext
                      items={collection.requests.map((item) => requestKey(item.id))}
                      strategy={verticalListSortingStrategy}
                    >
                      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                        {treeRows(collection, collapsed).map((row) =>
                          row.kind === 'folder' ? (
                            <FolderRow
                              key={row.path}
                              id={folderKey(collection.id, row.path)}
                              name={row.name}
                              depth={row.depth}
                              expanded={!collapsed.has(folderKey(collection.id, row.path))}
                              marked={
                                dragged !== null && target === folderKey(collection.id, row.path)
                              }
                              actions={props.folderActions(collection, row.path)}
                              onToggle={() => toggle(folderKey(collection.id, row.path))}
                              openMenu={openMenu}
                            />
                          ) : (
                            <RequestRow
                              key={row.request.id}
                              request={row.request}
                              depth={row.depth}
                              active={row.request.id === props.activeRequestId}
                              marked={foreign === requestKey(row.request.id)}
                              actions={props.requestActions(
                                collection,
                                collection.requests.indexOf(row.request),
                              )}
                              onOpen={() => props.onOpen(row.request)}
                              openMenu={openMenu}
                            />
                          ),
                        )}
                      </Box>
                    </SortableContext>
                  )}
                </Collapse>
              </SortableItem>
            );
          })}
        </Box>
      </SortableContext>
      <DragOverlay dropAnimation={{ duration: DURATION, easing: EASING }}>
        {dragged && source && (
          <Box
            sx={{
              ...rowSx,
              display: 'flex',
              alignItems: 'center',
              bgcolor: 'background.default',
              border: '1px solid',
              borderColor: 'primary.main',
              boxShadow: 'var(--template-palette-baseShadow)',
              cursor: 'grabbing',
            }}
          >
            {draggedRequest && <MethodLabel method={draggedRequest.method} />}
            <Box component="span" sx={ellipsis}>
              {draggedRequest?.name ?? source.name}
            </Box>
          </Box>
        )}
      </DragOverlay>
      {menu}
    </DndContext>
  );
}

function SortableItem(props: { id: string; marked: boolean; children: ReactNode }) {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: props.id,
  });
  return (
    <Box
      component="li"
      ref={setNodeRef}
      {...listeners}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      sx={{
        opacity: isDragging ? 0.4 : 1,
        borderRadius: 1,
        boxShadow: props.marked ? 'inset 0 0 0 2px var(--template-palette-primary-main)' : 'none',
      }}
    >
      {props.children}
    </Box>
  );
}

type FolderRowProps = {
  id: string;
  name: string;
  depth: number;
  expanded: boolean;
  marked: boolean;
  actions: MenuAction[];
  onToggle: () => void;
  openMenu: ReturnType<typeof useContextMenu>['openMenu'];
};

function FolderRow(props: FolderRowProps) {
  const { id, name, depth, expanded, marked, actions, onToggle, openMenu } = props;
  const { t } = useTranslation();
  const { setNodeRef } = useDroppable({ id });
  const label = `${t('common.actions')}: ${name}`;
  return (
    <Stack
      component="li"
      direction="row"
      ref={setNodeRef}
      onContextMenu={(event) => openMenu(event, label, actions)}
      sx={{
        alignItems: 'center',
        borderRadius: 1,
        boxShadow: marked ? 'inset 0 0 0 2px var(--template-palette-primary-main)' : 'none',
      }}
    >
      <ButtonBase aria-expanded={expanded} onClick={onToggle} sx={[rowSx, { pl: indent(depth) }]}>
        <ExpandMoreRoundedIcon
          sx={{
            fontSize: 18,
            flexShrink: 0,
            rotate: expanded ? '0deg' : '-90deg',
            transition: `rotate ${DURATION}ms ${EASING}`,
          }}
        />
        <FolderRoundedIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
        <Box component="span" sx={ellipsis}>
          {name}
        </Box>
      </ButtonBase>
      <ActionsMenu label={label} actions={actions} />
    </Stack>
  );
}

const indent = (depth: number) => 3.5 + depth * 2;

type RequestRowProps = {
  depth: number;
  request: RequestSummary;
  active: boolean;
  marked: boolean;
  actions: MenuAction[];
  onOpen: () => void;
  openMenu: ReturnType<typeof useContextMenu>['openMenu'];
};

function RequestRow(props: RequestRowProps) {
  const { request, depth, active, marked, actions, onOpen, openMenu } = props;
  const { t } = useTranslation();
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: requestKey(request.id),
  });
  const label = `${t('common.actions')}: ${request.name}`;
  return (
    <Stack
      component="li"
      direction="row"
      ref={setNodeRef}
      {...listeners}
      onMouseDown={(event) => {
        // Otherwise the collection around the request would be dragged as well.
        event.stopPropagation();
        listeners?.onMouseDown(event);
      }}
      onTouchStart={(event) => {
        event.stopPropagation();
        listeners?.onTouchStart(event);
      }}
      onContextMenu={(event) => openMenu(event, label, actions)}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      sx={{
        alignItems: 'center',
        opacity: isDragging ? 0.4 : 1,
        boxShadow: marked ? 'inset 0 2px var(--template-palette-primary-main)' : 'none',
      }}
    >
      <ButtonBase
        aria-current={active || undefined}
        title={request.name}
        onClick={onOpen}
        sx={[
          rowSx,
          { pl: indent(depth), transition: `background-color ${DURATION}ms ease-out` },
          active && { '&, &:hover': { bgcolor: 'action.selected' } },
        ]}
      >
        <MethodLabel method={request.method} aligned />
        <Box component="span" sx={ellipsis}>
          {request.name}
        </Box>
      </ButtonBase>
      <ActionsMenu label={label} actions={actions} />
    </Stack>
  );
}

const ellipsis = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
};

const rowSx = {
  flexGrow: 1,
  minWidth: 0,
  minHeight: 32,
  px: 1,
  gap: 1,
  justifyContent: 'flex-start',
  textAlign: 'left',
  borderRadius: 1,
  fontSize: 14,
  '&:hover': { bgcolor: 'action.hover' },
};
