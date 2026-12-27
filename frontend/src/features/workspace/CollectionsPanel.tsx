import { useState } from 'react';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useAppDispatch, useAppSelector } from '../../app/store';
import {
  useCreateCollectionMutation,
  useCreateRequestMutation,
  useDeleteCollectionMutation,
  useDeleteRequestMutation,
  useGetCollectionsQuery,
  useLazyExportPostmanQuery,
  useLazyGetRequestQuery,
  useDuplicateCollectionMutation,
  useMoveRequestMutation,
  useReorderCollectionsMutation,
  useStartRunMutation,
  useUpdateCollectionMutation,
  useUpdateRequestMutation,
} from '../../shared/api/api';
import type { Collection, RequestSummary } from '../../shared/api/types';
import { saveBlob } from '../../shared/lib/download';
import ActionsMenu, { type MenuAction } from '../../shared/ui/ActionsMenu';
import ConfirmDialog from '../../shared/ui/ConfirmDialog';
import NameDialog from '../../shared/ui/NameDialog';
import QueryGate from '../../shared/ui/QueryGate';
import { useNotify } from '../../shared/ui/useNotify';
import { useEnvironment } from '../environments/useEnvironment';
import {
  draftCreated,
  requestMoved,
  requestOpened,
  requestRenamed,
  requestsRemoved,
} from '../requests/workspaceSlice';
import { useCopyCurl } from '../requests/useCopyCurl';
import SampleRunButton from '../runs/SampleRunButton';
import AppearanceDialog from './AppearanceDialog';
import CollectionAuthDialog from './CollectionAuthDialog';
import CollectionTree from './CollectionTree';
import ImportDialog from './ImportDialog';
import { useProject } from './useProject';

type DialogState =
  | { kind: 'create' | 'import' }
  | {
      kind: 'rename-collection' | 'delete-collection' | 'auth' | 'appearance';
      collection: Collection;
    }
  | { kind: 'rename-request' | 'delete-request'; request: RequestSummary };

export default function CollectionsPanel({ onOpen }: { onOpen?: () => void }) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { notifyError } = useNotify();
  const project = useProject();
  const { selected: environment } = useEnvironment();
  const collections = useGetCollectionsQuery(project.id);
  const activeRequestId = useAppSelector(({ workspace }) => {
    const activeId = workspace.activeTabs[project.id];
    return workspace.tabs.find((tab) => tab.id === activeId)?.requestId;
  });
  const [dialog, setDialog] = useState<DialogState | null>(null);

  const [createCollection] = useCreateCollectionMutation();
  const [updateCollection] = useUpdateCollectionMutation();
  const [duplicateCollection] = useDuplicateCollectionMutation();
  const [reorderCollections] = useReorderCollectionsMutation();
  const [deleteCollection] = useDeleteCollectionMutation();
  const [moveRequest] = useMoveRequestMutation();
  const copyCurl = useCopyCurl();
  const [createRequest] = useCreateRequestMutation();
  const [updateRequest] = useUpdateRequestMutation();
  const [deleteRequest] = useDeleteRequestMutation();
  const [loadRequest] = useLazyGetRequestQuery();
  const [exportPostman] = useLazyExportPostmanQuery();
  const [startRun] = useStartRunMutation();

  async function attempt(action: () => Promise<unknown>) {
    try {
      await action();
    } catch (error) {
      notifyError(error);
    }
  }

  const open = (request: RequestSummary) =>
    attempt(async () => {
      dispatch(requestOpened(project.id, await loadRequest(request.id).unwrap()));
      onOpen?.();
    });

  const duplicate = (request: RequestSummary) =>
    attempt(async () => {
      const { collection_id, name, spec } = await loadRequest(request.id).unwrap();
      const copy = await createRequest({ collection_id, name: name.slice(0, 200), spec }).unwrap();
      dispatch(requestOpened(project.id, copy));
    });

  const move = (request: RequestSummary, collectionId: string, position: number) =>
    attempt(async () => {
      await moveRequest({ projectId: project.id, id: request.id, collectionId, position }).unwrap();
      dispatch(requestMoved({ id: request.id, collectionId }));
    });

  const moveCollections = (ids: string[]) =>
    attempt(() => reorderCollections({ projectId: project.id, ids }).unwrap());

  const copyAsCurl = (request: RequestSummary) =>
    attempt(async () => {
      const { spec, collection_id } = await loadRequest(request.id).unwrap();
      await copyCurl(spec, collection_id);
    });

  function createDraft(collectionId?: string) {
    dispatch(draftCreated(project.id, { collectionId }));
    onOpen?.();
  }

  const run = (collection: Collection) =>
    attempt(async () => {
      const started = await startRun({
        collectionId: collection.id,
        environment_id: environment?.id ?? null,
      }).unwrap();
      await navigate(`/runs/${started.id}`, { viewTransition: true });
    });

  const exportCollection = (collection: Collection) =>
    attempt(async () => {
      const document = await exportPostman(collection.id).unwrap();
      const blob = new Blob([JSON.stringify(document, null, 2)], { type: 'application/json' });
      saveBlob(blob, `${collection.name}.postman_collection.json`);
    });

  const swapped = (ids: string[], index: number, offset: -1 | 1) => {
    const next = [...ids];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    return next;
  };

  function collectionActions(collection: Collection, index: number): MenuAction[] {
    const ids = collections.data?.map((item) => item.id) ?? [];
    return [
      { label: t('collections.new_request'), onSelect: () => createDraft(collection.id) },
      {
        label: t('collections.run'),
        disabled: collection.requests.length === 0,
        onSelect: () => void run(collection),
      },
      { label: t('collections.auth'), onSelect: () => setDialog({ kind: 'auth', collection }) },
      {
        label: t('collections.appearance'),
        onSelect: () => setDialog({ kind: 'appearance', collection }),
      },
      {
        label: t('common.duplicate'),
        onSelect: () =>
          void attempt(() =>
            duplicateCollection({
              id: collection.id,
              name: t('common.copy_name', { name: collection.name }).slice(0, 200),
            }).unwrap(),
          ),
      },
      { label: t('collections.export'), onSelect: () => void exportCollection(collection) },
      {
        label: t('common.rename'),
        onSelect: () => setDialog({ kind: 'rename-collection', collection }),
      },
      {
        label: t('requests.move_up'),
        disabled: index === 0,
        onSelect: () => void moveCollections(swapped(ids, index, -1)),
      },
      {
        label: t('requests.move_down'),
        disabled: index === ids.length - 1,
        onSelect: () => void moveCollections(swapped(ids, index, 1)),
      },
      {
        label: t('common.delete'),
        onSelect: () => setDialog({ kind: 'delete-collection', collection }),
      },
    ];
  }

  function requestActions(collection: Collection, index: number): MenuAction[] {
    const request = collection.requests[index];
    return [
      { label: t('common.open'), onSelect: () => void open(request) },
      { label: t('requests.copy_curl'), onSelect: () => void copyAsCurl(request) },
      { label: t('common.duplicate'), onSelect: () => void duplicate(request) },
      { label: t('common.rename'), onSelect: () => setDialog({ kind: 'rename-request', request }) },
      {
        label: t('requests.move_up'),
        disabled: index === 0,
        onSelect: () => void move(request, collection.id, index - 1),
      },
      {
        label: t('requests.move_down'),
        disabled: index === collection.requests.length - 1,
        onSelect: () => void move(request, collection.id, index + 1),
      },
      ...(collections.data ?? [])
        .filter((item) => item.id !== collection.id)
        .slice(0, 8)
        .map((item) => ({
          label: t('requests.move_to', { name: item.name }),
          onSelect: () => void move(request, item.id, item.requests.length),
        })),
      { label: t('common.delete'), onSelect: () => setDialog({ kind: 'delete-request', request }) },
    ];
  }

  const closeDialog = () => setDialog(null);

  return (
    <Stack sx={{ height: '100%', minHeight: 0 }}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5, pl: 2, pr: 1, py: 1.25 }}>
        <Typography component="h2" variant="subtitle2" sx={{ mr: 'auto' }}>
          {t('collections.title')}
        </Typography>
        <Button size="small" onClick={() => setDialog({ kind: 'import' })}>
          {t('collections.import_short')}
        </Button>
        <ActionsMenu
          label={t('common.add')}
          icon={<AddRoundedIcon sx={{ fontSize: 20 }} />}
          actions={[
            { label: t('collections.new'), onSelect: () => setDialog({ kind: 'create' }) },
            { label: t('collections.new_request'), onSelect: () => createDraft() },
            { label: t('collections.import'), onSelect: () => setDialog({ kind: 'import' }) },
          ]}
        />
      </Stack>
      <Box sx={{ flexGrow: 1, overflowY: 'auto', px: 1, pb: 2 }}>
        <QueryGate query={collections}>
          {(items) =>
            items.length === 0 ? (
              <Stack sx={{ px: 1, gap: 1.5, alignItems: 'flex-start' }}>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  {t('collections.empty')}
                </Typography>
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => setDialog({ kind: 'create' })}
                >
                  {t('collections.new')}
                </Button>
                <SampleRunButton size="small" />
              </Stack>
            ) : (
              <CollectionTree
                collections={items}
                activeRequestId={activeRequestId}
                collectionActions={collectionActions}
                requestActions={requestActions}
                onOpen={(request) => void open(request)}
                onAppearance={(collection) => setDialog({ kind: 'appearance', collection })}
                onMoveCollections={(ids) => void moveCollections(ids)}
                onMoveRequest={(request, collectionId, position) =>
                  void move(request, collectionId, position)
                }
              />
            )
          }
        </QueryGate>
      </Box>

      {dialog?.kind === 'import' && (
        <ImportDialog onClose={closeDialog} onDone={() => onOpen?.()} />
      )}
      {dialog?.kind === 'auth' && (
        <CollectionAuthDialog collection={dialog.collection} onClose={closeDialog} />
      )}
      {dialog?.kind === 'appearance' && (
        <AppearanceDialog collection={dialog.collection} onClose={closeDialog} />
      )}
      {dialog?.kind === 'create' && (
        <NameDialog
          title={t('collections.new')}
          submitLabel={t('common.create')}
          onClose={closeDialog}
          onSubmit={(name) => createCollection({ project_id: project.id, name }).unwrap()}
        />
      )}
      {dialog?.kind === 'rename-collection' && (
        <NameDialog
          title={t('collections.rename')}
          initial={dialog.collection.name}
          submitLabel={t('common.rename')}
          onClose={closeDialog}
          onSubmit={(name) => updateCollection({ id: dialog.collection.id, name }).unwrap()}
        />
      )}
      {dialog?.kind === 'delete-collection' && (
        <ConfirmDialog
          title={t('collections.delete')}
          text={t('collections.delete_text', { name: dialog.collection.name })}
          confirmLabel={t('common.delete')}
          onClose={closeDialog}
          onConfirm={async () => {
            await deleteCollection(dialog.collection.id).unwrap();
            dispatch(requestsRemoved(dialog.collection.requests.map((request) => request.id)));
          }}
        />
      )}
      {dialog?.kind === 'rename-request' && (
        <NameDialog
          title={t('requests.rename')}
          initial={dialog.request.name}
          submitLabel={t('common.rename')}
          onClose={closeDialog}
          onSubmit={async (name) => {
            await updateRequest({ id: dialog.request.id, name }).unwrap();
            dispatch(requestRenamed({ id: dialog.request.id, name }));
          }}
        />
      )}
      {dialog?.kind === 'delete-request' && (
        <ConfirmDialog
          title={t('requests.delete')}
          text={t('requests.delete_text', { name: dialog.request.name })}
          confirmLabel={t('common.delete')}
          onClose={closeDialog}
          onConfirm={async () => {
            await deleteRequest(dialog.request.id).unwrap();
            dispatch(requestsRemoved([dialog.request.id]));
          }}
        />
      )}
    </Stack>
  );
}
