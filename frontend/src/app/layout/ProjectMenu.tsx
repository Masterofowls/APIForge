import { useId, useState } from 'react';
import UnfoldMoreRoundedIcon from '@mui/icons-material/UnfoldMoreRounded';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Divider from '@mui/material/Divider';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { useTranslation } from 'react-i18next';
import { projectRemoved, projectSelected } from '../../features/requests/workspaceSlice';
import { useProject } from '../../features/workspace/useProject';
import {
  useCreateProjectMutation,
  useDeleteProjectMutation,
  useGetProjectsQuery,
  useRenameProjectMutation,
} from '../../shared/api/api';
import ConfirmDialog from '../../shared/ui/ConfirmDialog';
import NameDialog from '../../shared/ui/NameDialog';
import { useAppDispatch } from '../store';

export default function ProjectMenu() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const project = useProject();
  const { data: projects = [] } = useGetProjectsQuery();
  const [createProject] = useCreateProjectMutation();
  const [renameProject] = useRenameProjectMutation();
  const [deleteProject] = useDeleteProjectMutation();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [dialog, setDialog] = useState<'create' | 'rename' | 'delete' | null>(null);
  const menuId = useId();

  function openDialog(kind: typeof dialog) {
    setAnchor(null);
    setDialog(kind);
  }

  return (
    <>
      <ButtonBase
        aria-label={`${t('projects.label')}: ${project.name}`}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        aria-controls={anchor ? menuId : undefined}
        onClick={(event) => setAnchor(event.currentTarget)}
        sx={{
          width: '100%',
          minHeight: 36,
          px: 1,
          gap: 1,
          justifyContent: 'space-between',
          borderRadius: 1,
          '&:hover': { bgcolor: 'action.hover' },
        }}
      >
        <Box
          component="span"
          sx={{
            fontWeight: 600,
            fontSize: 15,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {project.name}
        </Box>
        <UnfoldMoreRoundedIcon sx={{ fontSize: 18 }} />
      </ButtonBase>
      <Menu
        id={menuId}
        anchorEl={anchor}
        open={anchor !== null}
        onClose={() => setAnchor(null)}
        slotProps={{ paper: { sx: { minWidth: 200, maxWidth: 320, maxHeight: '70vh' } } }}
      >
        {projects.map((item) => (
          <MenuItem
            key={item.id}
            selected={item.id === project.id}
            onClick={() => {
              dispatch(projectSelected(item.id));
              setAnchor(null);
            }}
          >
            {item.name}
          </MenuItem>
        ))}
        <Divider />
        <MenuItem onClick={() => openDialog('create')}>{t('projects.new')}</MenuItem>
        <MenuItem onClick={() => openDialog('rename')}>{t('projects.rename')}</MenuItem>
        <MenuItem onClick={() => openDialog('delete')}>{t('projects.delete')}</MenuItem>
      </Menu>
      {dialog === 'create' && (
        <NameDialog
          title={t('projects.new')}
          submitLabel={t('common.create')}
          onClose={() => setDialog(null)}
          onSubmit={async (name) => {
            const created = await createProject(name).unwrap();
            dispatch(projectSelected(created.id));
          }}
        />
      )}
      {dialog === 'rename' && (
        <NameDialog
          title={t('projects.rename')}
          initial={project.name}
          submitLabel={t('common.rename')}
          onClose={() => setDialog(null)}
          onSubmit={(name) => renameProject({ id: project.id, name }).unwrap()}
        />
      )}
      {dialog === 'delete' && (
        <ConfirmDialog
          title={t('projects.delete')}
          text={t('projects.delete_text', { name: project.name })}
          confirmLabel={t('common.delete')}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await deleteProject(project.id).unwrap();
            dispatch(projectRemoved(project.id));
          }}
        />
      )}
    </>
  );
}
