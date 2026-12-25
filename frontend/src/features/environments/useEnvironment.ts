import { useAppSelector } from '../../app/store';
import { useGetEnvironmentsQuery } from '../../shared/api/api';
import type { Environment } from '../../shared/api/types';
import { useProject } from '../workspace/useProject';

const NO_ENVIRONMENTS: Environment[] = [];

/** The remembered environment may already be deleted, so it is looked up in the current list. */
export function useEnvironment() {
  const project = useProject();
  const { data = NO_ENVIRONMENTS } = useGetEnvironmentsQuery(project.id);
  const selectedId = useAppSelector((state) => state.workspace.environments[project.id]);
  return { environments: data, selected: data.find((item) => item.id === selectedId) ?? null };
}
