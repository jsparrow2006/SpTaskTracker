import type { TaskDto, TaskFilterValues } from '@sptt/shared';

/**
 * Общие фильтры задач для доски и списка.
 * Состояние живёт в `stores/taskViewStore` и сохраняется в localStorage
 * по проекту — фильтры и режим отображения переживают перезагрузку.
 * Тип общий с сервером (пресеты фильтров хранятся в БД как `TaskFilterValues`).
 */
export type { TaskFilterValues };
export type TaskFilters = TaskFilterValues;

export const EMPTY_TASK_FILTERS: TaskFilters = {
  query: '',
  statusId: '',
  assigneeId: '',
  versionId: '',
  sort: 'key',
};

/** Режим отображения задач: доска или список. */
export type TaskViewMode = 'board' | 'list';

export interface TaskViewSettings {
  filters: TaskFilters;
  mode: TaskViewMode;
}

const STORAGE_KEY = 'sptt.taskView';

function readAll(): Record<string, Partial<TaskViewSettings>> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, Partial<TaskViewSettings>>) : {};
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, Partial<TaskViewSettings>>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // localStorage недоступен (приватный режим) — просто не сохраняем.
  }
}

function normalizeFilters(raw: unknown): TaskFilters {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Partial<TaskFilters>;
  return {
    query: typeof value.query === 'string' ? value.query : '',
    statusId: typeof value.statusId === 'string' ? value.statusId : '',
    assigneeId: typeof value.assigneeId === 'string' ? value.assigneeId : '',
    versionId: typeof value.versionId === 'string' ? value.versionId : '',
    sort: value.sort === 'title' || value.sort === 'updated' ? value.sort : 'key',
  };
}

/** Сохранённые настройки вида (фильтры + режим) для проекта. */
export function loadTaskView(projectId: string): TaskViewSettings {
  const saved = readAll()[projectId];
  return {
    filters: normalizeFilters(saved?.filters),
    mode: saved?.mode === 'list' ? 'list' : 'board',
  };
}

/** Частично обновить и сохранить настройки вида проекта. */
export function saveTaskView(projectId: string, patch: Partial<TaskViewSettings>): TaskViewSettings {
  const all = readAll();
  const current = loadTaskView(projectId);
  const next: TaskViewSettings = {
    filters: patch.filters ? normalizeFilters(patch.filters) : current.filters,
    mode: patch.mode ?? current.mode,
  };
  all[projectId] = next;
  writeAll(all);
  return next;
}

/** Подходит ли задача под фильтры (поиск + колонка + исполнитель + версия). */
export function matchesTaskFilters(task: TaskDto, filters: TaskFilters): boolean {
  const query = filters.query.trim().toLowerCase();
  if (query && !task.title.toLowerCase().includes(query) && !task.key.toLowerCase().includes(query)) return false;
  if (filters.statusId && task.statusId !== filters.statusId) return false;
  if (filters.assigneeId === 'none' && task.assigneeId !== null) return false;
  if (filters.assigneeId && filters.assigneeId !== 'none' && task.assigneeId !== filters.assigneeId) return false;
  if (filters.versionId === 'none' && task.versionId !== null) return false;
  if (filters.versionId && filters.versionId !== 'none' && task.versionId !== filters.versionId) return false;
  return true;
}

/** Есть ли активные фильтры (для кнопки «Сбросить»). */
export function hasActiveFilters(filters: TaskFilters): boolean {
  return Boolean(filters.query || filters.statusId || filters.assigneeId || filters.versionId);
}

/** Полное совпадение наборов фильтров — для подсветки активного пресета. */
export function sameFilters(a: TaskFilters, b: TaskFilters): boolean {
  return (
    a.query === b.query &&
    a.statusId === b.statusId &&
    a.assigneeId === b.assigneeId &&
    a.versionId === b.versionId &&
    a.sort === b.sort
  );
}
