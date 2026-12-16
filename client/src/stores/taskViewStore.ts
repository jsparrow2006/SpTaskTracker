import { create } from 'zustand';
import {
  EMPTY_TASK_FILTERS,
  loadTaskView,
  saveTaskView,
  type TaskFilters,
} from '../lib/taskFilters';

/**
 * Общее состояние вида «Задачи» (доска + список): фильтры по колонке,
 * исполнителю, версии, поиску и сортировке. Состояние — на проект и
 * сохраняется в localStorage, чтобы пережить перезагрузку страницы.
 */
interface TaskViewState {
  /** Проект, для которого загружены фильтры ('' — ещё не загружены). */
  projectId: string;
  filters: TaskFilters;
  /** Загрузить сохранённые фильтры проекта (идемпотентно). */
  init: (projectId: string) => void;
  patch: (patch: Partial<TaskFilters>) => void;
  reset: () => void;
}

export const useTaskViewStore = create<TaskViewState>((set, get) => ({
  projectId: '',
  filters: EMPTY_TASK_FILTERS,

  init: (projectId) => {
    if (!projectId || get().projectId === projectId) return;
    set({ projectId, filters: loadTaskView(projectId).filters });
  },

  patch: (patch) => {
    const { projectId, filters } = get();
    const next = { ...filters, ...patch };
    set({ filters: next });
    if (projectId) saveTaskView(projectId, { filters: next });
  },

  reset: () => get().patch(EMPTY_TASK_FILTERS),
}));
