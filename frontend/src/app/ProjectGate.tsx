import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ProjectContext } from '../features/workspace/useProject';
import { useGetProjectsQuery, useOpenDefaultProjectMutation } from '../shared/api/api';
import QueryGate from '../shared/ui/QueryGate';
import AppLayout from './layout/AppLayout';
import { useAppSelector } from './store';

/** Every page works inside a project, so the first one is created without asking. */
export default function ProjectGate() {
  const { t } = useTranslation();
  const projects = useGetProjectsQuery();
  const selectedId = useAppSelector((state) => state.workspace.projectId);
  const [openDefaultProject, { error }] = useOpenDefaultProjectMutation();
  const isEmpty = projects.data?.length === 0;
  const project = projects.data?.find((item) => item.id === selectedId) ?? projects.data?.[0];

  useEffect(() => {
    // The server creates the project once, even when it is asked twice.
    if (isEmpty) void openDefaultProject(t('projects.default_name'));
  }, [isEmpty, openDefaultProject, t]);

  return (
    <QueryGate
      skeleton="window"
      query={{
        data: project,
        error: projects.error ?? error,
        refetch: () =>
          isEmpty ? openDefaultProject(t('projects.default_name')) : projects.refetch(),
      }}
    >
      {(current) => (
        <ProjectContext value={current}>
          <AppLayout />
        </ProjectContext>
      )}
    </QueryGate>
  );
}
