import { useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import { useTranslation } from 'react-i18next';
import EnvironmentForm from '../features/environments/EnvironmentForm';
import { useProject } from '../features/workspace/useProject';
import {
  useCreateEnvironmentMutation,
  useDeleteEnvironmentMutation,
  useDuplicateEnvironmentMutation,
  useGetEnvironmentsQuery,
} from '../shared/api/api';
import type { Environment } from '../shared/api/types';
import ConfirmDialog from '../shared/ui/ConfirmDialog';
import picture from '../assets/banners/request-dark.webp';
import Banner from '../shared/ui/Banner';
import NameDialog from '../shared/ui/NameDialog';
import Page from '../shared/ui/Page';
import QueryGate from '../shared/ui/QueryGate';
import { useContextMenu } from '../shared/ui/useContextMenu';
import { useNotify } from '../shared/ui/useNotify';

export default function EnvironmentsPage() {
  const { t } = useTranslation();
  const project = useProject();
  const query = useGetEnvironmentsQuery(project.id);
  const [createEnvironment] = useCreateEnvironmentMutation();
  const [deleteEnvironment] = useDeleteEnvironmentMutation();
  const [duplicateEnvironment] = useDuplicateEnvironmentMutation();
  const { notifyError } = useNotify();
  const { openMenu, menu } = useContextMenu();
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Environment | null>(null);

  async function duplicate({ id, name }: Environment) {
    try {
      const copy = await duplicateEnvironment({
        id,
        name: t('common.copy_name', { name }).slice(0, 200),
      }).unwrap();
      setOpenId(copy.id);
    } catch (error) {
      notifyError(error);
    }
  }

  const createButton = (
    <Button variant="contained" onClick={() => setCreating(true)}>
      {t('environments.new')}
    </Button>
  );

  return (
    <Page title={t('nav.environments')} actions={query.data?.length ? createButton : undefined}>
      <QueryGate query={query} skeleton="split">
        {(environments) => {
          const open = environments.find((item) => item.id === openId) ?? environments[0];
          if (!open) {
            return (
              <Banner
                title={t('environments.empty_title')}
                text={t('environments.empty_text')}
                image={picture}
              >
                {createButton}
              </Banner>
            );
          }
          return (
            <Box
              sx={{
                display: 'grid',
                gap: 3,
                gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '220px minmax(0, 1fr)' },
              }}
            >
              <List
                dense
                aria-label={t('nav.environments')}
                disablePadding
                sx={{ alignSelf: 'start' }}
              >
                {environments.map((item) => (
                  <ListItem
                    key={item.id}
                    disablePadding
                    onContextMenu={(event) =>
                      openMenu(event, `${t('common.actions')}: ${item.name}`, [
                        { label: t('common.open'), onSelect: () => setOpenId(item.id) },
                        { label: t('common.duplicate'), onSelect: () => void duplicate(item) },
                        { label: t('common.delete'), onSelect: () => setDeleting(item) },
                      ])
                    }
                  >
                    <ListItemButton
                      selected={item.id === open.id}
                      aria-current={item.id === open.id || undefined}
                      onClick={() => setOpenId(item.id)}
                    >
                      <ListItemText primary={item.name} />
                    </ListItemButton>
                  </ListItem>
                ))}
              </List>
              <EnvironmentForm
                key={open.id}
                environment={open}
                onDelete={() => setDeleting(open)}
                onDuplicate={() => void duplicate(open)}
              />
            </Box>
          );
        }}
      </QueryGate>
      {menu}
      {creating && (
        <NameDialog
          title={t('environments.new')}
          submitLabel={t('common.create')}
          onClose={() => setCreating(false)}
          onSubmit={async (name) => {
            const created = await createEnvironment({ project_id: project.id, name }).unwrap();
            setOpenId(created.id);
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={t('environments.delete')}
          text={t('environments.delete_text', { name: deleting.name })}
          confirmLabel={t('common.delete')}
          onClose={() => setDeleting(null)}
          onConfirm={() => deleteEnvironment(deleting.id).unwrap()}
        />
      )}
    </Page>
  );
}
