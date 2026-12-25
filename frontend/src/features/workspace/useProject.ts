import { createContext, useContext } from 'react';
import type { Project } from '../../shared/api/types';

export const ProjectContext = createContext<Project | null>(null);

export function useProject(): Project {
  const project = useContext(ProjectContext);
  if (!project) throw new Error('useProject needs a selected project');
  return project;
}
