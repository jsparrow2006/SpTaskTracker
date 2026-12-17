import { create } from 'zustand';
import type {
  Capability,
  ProjectContextDto,
  ProjectDto,
  StatusDto,
  TaskDto,
  TaskTypeDto,
  VersionDto,
} from '@sptt/shared';
import { api, ApiError } from '../lib/api';

interface ProjectState {
  projects: ProjectDto[];
  current: ProjectContextDto | null;
  tasks: TaskDto[];
  loading: boolean;
  error: string | null;
  loadProjects: () => Promise<void>;
  loadProject: (projectId: string) => Promise<void>;
  loadTasks: (projectId: string) => Promise<void>;
  saveContext: (projectId: string, context: ProjectContextDto) => void;
  /** Удалить проект и обнулить контекст, чтобы шапка не вела на удалённый проект. */
  removeProject: (projectId: string) => Promise<void>;
  reset: () => void;
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  projects: [],
  current: null,
  tasks: [],
  loading: false,
  error: null,

  loadProjects: async () => {
    set({ loading: true, error: null });
    try {
      const { projects } = await api.get<{ projects: ProjectDto[] }>('/api/projects');
      set({ projects, loading: false });
    } catch (error) {
      set({ loading: false, error: error instanceof ApiError ? error.message : 'Не удалось загрузить проекты' });
    }
  },

  loadProject: async (projectId) => {
    set({ loading: true, error: null });
    try {
      const { project } = await api.get<{ project: ProjectContextDto }>(`/api/projects/${projectId}`);
      set({ current: project, loading: false });
    } catch (error) {
      set({ current: null, loading: false, error: error instanceof ApiError ? error.message : 'Не удалось загрузить проект' });
    }
  },

  loadTasks: async (projectId) => {
    try {
      const { tasks } = await api.get<{ tasks: TaskDto[] }>(`/api/projects/${projectId}/tasks`);
      set({ tasks });
    } catch (error) {
      set({ error: error instanceof ApiError ? error.message : 'Не удалось загрузить задачи' });
    }
  },

  saveContext: (projectId, context) => {
    if (get().current?.project.id === projectId) set({ current: context });
  },

  removeProject: async (projectId) => {
    await api.delete(`/api/projects/${projectId}`);
    set({ current: null, tasks: [] });
    await get().loadProjects();
  },

  reset: () => set({ projects: [], current: null, tasks: [], loading: false, error: null }),
}));

export const selectProject = (state: ProjectState): ProjectContextDto | null => state.current;
export const selectStatuses = (state: ProjectState): StatusDto[] => state.current?.statuses ?? [];
export const selectTypes = (state: ProjectState): TaskTypeDto[] => state.current?.types ?? [];
export const selectVersions = (state: ProjectState): VersionDto[] => state.current?.versions ?? [];
export const selectCan = (capability: Capability) => (state: ProjectState): boolean => {
  const current = state.current;
  if (!current) return false;
  if (current.role === 'owner') return capability !== 'project.delete' || true;
  if (current.role === 'admin') return capability !== 'project.delete';
  if (current.role === 'member') return current.grants.includes(capability) || ['task.create', 'task.edit', 'task.move', 'doc.create', 'doc.edit', 'doc.attach'].includes(capability);
  return false;
};
