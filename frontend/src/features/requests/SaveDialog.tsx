import { useState, type FormEvent } from 'react';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormHelperText from '@mui/material/FormHelperText';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { useTranslation } from 'react-i18next';
import {
  useCreateCollectionMutation,
  useCreateRequestMutation,
  useGetCollectionsQuery,
} from '../../shared/api/api';
import { errorText } from '../../shared/api/errors';
import type { SavedRequest } from '../../shared/api/types';
import { foldersOf } from '../workspace/folders';
import type { RequestTab } from './workspaceSlice';

const NEW_COLLECTION = 'new';

type Props = { tab: RequestTab; onSaved: (request: SavedRequest) => void; onClose: () => void };

export default function SaveDialog({ tab, onSaved, onClose }: Props) {
  const { t } = useTranslation();
  const { data: collections = [] } = useGetCollectionsQuery(tab.projectId);
  const [createCollection] = useCreateCollectionMutation();
  const [createRequest] = useCreateRequestMutation();
  const [name, setName] = useState(tab.name);
  const [picked, setPicked] = useState(tab.collectionId ?? '');
  const [collectionName, setCollectionName] = useState('');
  const [pickedFolder, setPickedFolder] = useState(tab.folder ?? '');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const exists = collections.some((item) => item.id === picked);
  const target =
    exists || picked === NEW_COLLECTION ? picked : (collections[0]?.id ?? NEW_COLLECTION);
  const folders = foldersOf(collections.find((item) => item.id === target));
  const folder = folders.includes(pickedFolder) ? pickedFolder : '';
  const complete = name.trim() && (target !== NEW_COLLECTION || collectionName.trim());

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    try {
      let collectionId = target;
      if (target === NEW_COLLECTION) {
        const created = await createCollection({
          project_id: tab.projectId,
          name: collectionName.trim(),
        }).unwrap();
        collectionId = created.id;
        setPicked(created.id);
      }
      onSaved(
        await createRequest({
          collection_id: collectionId,
          name: name.trim(),
          spec: tab.draft,
          folder,
        }).unwrap(),
      );
      onClose();
    } catch (failure) {
      setError(errorText(t, failure));
      setPending(false);
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <form onSubmit={handleSubmit}>
        <DialogTitle>{t('requests.save_title')}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <TextField
            autoFocus
            required
            margin="dense"
            label={t('common.name')}
            value={name}
            onChange={(event) => setName(event.target.value)}
            slotProps={{ htmlInput: { maxLength: 200 } }}
          />
          <TextField
            select
            label={t('requests.collection')}
            value={target}
            onChange={(event) => setPicked(event.target.value)}
          >
            {collections.map((item) => (
              <MenuItem key={item.id} value={item.id}>
                {item.name}
              </MenuItem>
            ))}
            <MenuItem value={NEW_COLLECTION}>{t('collections.new')}</MenuItem>
          </TextField>
          {folders.length > 0 && (
            <TextField
              select
              label={t('folders.folder')}
              value={folder}
              onChange={(event) => setPickedFolder(event.target.value)}
              slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
            >
              <MenuItem value="">{t('folders.root')}</MenuItem>
              {folders.map((path) => (
                <MenuItem key={path} value={path}>
                  {path}
                </MenuItem>
              ))}
            </TextField>
          )}
          {target === NEW_COLLECTION && (
            <TextField
              required
              label={t('requests.new_collection_name')}
              value={collectionName}
              onChange={(event) => setCollectionName(event.target.value)}
              slotProps={{ htmlInput: { maxLength: 200 } }}
            />
          )}
          {error && (
            <FormHelperText error role="alert">
              {error}
            </FormHelperText>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="contained" disabled={!complete || pending}>
            {t('common.save')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
