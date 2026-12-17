import { randomUUID } from 'node:crypto';
import type { TaskFilterValues } from '@sptt/shared';
import type { Db } from './sqlite.js';

export interface FilterPresetRow {
  id: string;
  user_id: string;
  project_id: string;
  name: string;
  /** JSON со значениями `TaskFilterValues`. */
  filters: string;
  created_at: number;
  updated_at: number;
}

/**
 * Пресеты фильтров задач: личные (на пользователя) и по проекту — фильтры
 * ссылаются на колонки/версии/исполнителей конкретного проекта.
 * Уникальное имя — внутри пары (user, project).
 */
export class FilterPresetRepository {
  constructor(private readonly db: Db) {}

  list(userId: string, projectId: string): FilterPresetRow[] {
    return this.db
      .prepare(
        'SELECT * FROM filter_presets WHERE user_id = ? AND project_id = ? ORDER BY name COLLATE NOCASE',
      )
      .all(userId, projectId) as FilterPresetRow[];
  }

  findById(userId: string, projectId: string, presetId: string): FilterPresetRow | undefined {
    return this.db
      .prepare('SELECT * FROM filter_presets WHERE id = ? AND user_id = ? AND project_id = ?')
      .get(presetId, userId, projectId) as FilterPresetRow | undefined;
  }

  create(userId: string, projectId: string, params: { name: string; filters: TaskFilterValues }): FilterPresetRow {
    const now = Date.now();
    const row: FilterPresetRow = {
      id: randomUUID(),
      user_id: userId,
      project_id: projectId,
      name: params.name,
      filters: JSON.stringify(params.filters),
      created_at: now,
      updated_at: now,
    };
    this.db
      .prepare(
        `INSERT INTO filter_presets (id, user_id, project_id, name, filters, created_at, updated_at)
         VALUES (@id, @user_id, @project_id, @name, @filters, @created_at, @updated_at)`,
      )
      .run(row);
    return row;
  }

  update(
    userId: string,
    projectId: string,
    presetId: string,
    patch: { name?: string; filters?: TaskFilterValues },
  ): FilterPresetRow | undefined {
    const fields: string[] = [];
    const params: Record<string, unknown> = { id: presetId, user_id: userId, project_id: projectId, updated_at: Date.now() };

    if (patch.name !== undefined) {
      fields.push('name = @name');
      params.name = patch.name;
    }
    if (patch.filters !== undefined) {
      fields.push('filters = @filters');
      params.filters = JSON.stringify(patch.filters);
    }
    if (fields.length === 0) return this.findById(userId, projectId, presetId);

    const result = this.db
      .prepare(
        `UPDATE filter_presets SET ${fields.join(', ')}, updated_at = @updated_at
          WHERE id = @id AND user_id = @user_id AND project_id = @project_id`,
      )
      .run(params);
    if (result.changes === 0) return undefined;
    return this.findById(userId, projectId, presetId);
  }

  delete(userId: string, projectId: string, presetId: string): boolean {
    const result = this.db
      .prepare('DELETE FROM filter_presets WHERE id = ? AND user_id = ? AND project_id = ?')
      .run(presetId, userId, projectId);
    return result.changes > 0;
  }
}

/** Значения фильтров из JSON-колонки (мусор → null). */
export function parseFilters(row: FilterPresetRow): TaskFilterValues | null {
  try {
    const parsed: unknown = JSON.parse(row.filters);
    return parsed && typeof parsed === 'object' ? (parsed as TaskFilterValues) : null;
  } catch {
    return null;
  }
}
