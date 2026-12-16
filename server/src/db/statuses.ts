import { randomUUID } from 'node:crypto';
import type { Db } from './sqlite.js';

export interface StatusRow {
  id: string;
  project_id: string;
  name: string;
  position: number;
  is_done: number;
  created_at: number;
  updated_at: number;
}

export class StatusRepository {
  constructor(private readonly db: Db) {}

  list(projectId: string): StatusRow[] {
    return this.db
      .prepare(
        'SELECT * FROM task_statuses WHERE project_id = ? ORDER BY position, created_at',
      )
      .all(projectId) as StatusRow[];
  }

  findById(projectId: string, statusId: string): StatusRow | undefined {
    return this.db
      .prepare('SELECT * FROM task_statuses WHERE id = ? AND project_id = ?')
      .get(statusId, projectId) as StatusRow | undefined;
  }

  /** Первая колонка проекта — дефолт для новой корневой задачи. */
  findFirst(projectId: string): StatusRow | undefined {
    return this.db
      .prepare(
        'SELECT * FROM task_statuses WHERE project_id = ? ORDER BY position, created_at LIMIT 1',
      )
      .get(projectId) as StatusRow | undefined;
  }

  count(projectId: string): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS n FROM task_statuses WHERE project_id = ?')
      .get(projectId) as { n: number };
    return row.n;
  }

  create(projectId: string, params: { name: string; isDone?: boolean }): StatusRow {
    const run = this.db.transaction((): StatusRow => {
      const now = Date.now();
      const max = this.db
        .prepare(
          'SELECT COALESCE(MAX(position), -1) AS p FROM task_statuses WHERE project_id = ?',
        )
        .get(projectId) as { p: number };
      const row: StatusRow = {
        id: randomUUID(),
        project_id: projectId,
        name: params.name,
        position: max.p + 1,
        is_done: params.isDone ? 1 : 0,
        created_at: now,
        updated_at: now,
      };
      this.db
        .prepare(
          `INSERT INTO task_statuses
             (id, project_id, name, position, is_done, created_at, updated_at)
           VALUES (@id, @project_id, @name, @position, @is_done, @created_at, @updated_at)`,
        )
        .run(row);
      return row;
    });

    return run();
  }

  update(
    projectId: string,
    statusId: string,
    patch: { name?: string; isDone?: boolean },
  ): StatusRow | undefined {
    const fields: string[] = [];
    const params: Record<string, unknown> = { id: statusId, project_id: projectId, updated_at: Date.now() };

    if (patch.name !== undefined) {
      fields.push('name = @name');
      params.name = patch.name;
    }
    if (patch.isDone !== undefined) {
      fields.push('is_done = @is_done');
      params.is_done = patch.isDone ? 1 : 0;
    }
    if (fields.length === 0) return this.findById(projectId, statusId);

    const result = this.db
      .prepare(
        `UPDATE task_statuses SET ${fields.join(', ')}, updated_at = @updated_at
          WHERE id = @id AND project_id = @project_id`,
      )
      .run(params);
    if (result.changes === 0) return undefined;
    return this.findById(projectId, statusId);
  }

  /** Переписать порядок: `ids` — полный новый порядок колонок проекта. */
  reorder(projectId: string, ids: readonly string[]): void {
    const run = this.db.transaction((): void => {
      const now = Date.now();
      ids.forEach((id, index) => {
        this.db
          .prepare(
            `UPDATE task_statuses SET position = ?, updated_at = ?
              WHERE id = ? AND project_id = ?`,
          )
          .run(index, now, id, projectId);
      });
    });
    run();
  }

  /**
   * Удалить колонку, предварительно переведя её задачи в `moveTo`.
   * `moveTo` обязателен, если в колонке есть задачи; последняя колонка
   * удаляться не может.
   */
  delete(projectId: string, statusId: string, moveTo?: string): boolean {
    const run = this.db.transaction((): boolean => {
      const status = this.findById(projectId, statusId);
      if (!status) return false;
      if (this.count(projectId) <= 1) return false;

      const taskCount = this.db
        .prepare(
          'SELECT COUNT(*) AS n FROM tasks WHERE project_id = ? AND status_id = ?',
        )
        .get(projectId, statusId) as { n: number };

      if (taskCount.n > 0) {
        if (!moveTo || moveTo === statusId) return false;
        const target = this.findById(projectId, moveTo);
        if (!target) return false;

        this.db
          .prepare(
            'UPDATE tasks SET status_id = ?, updated_at = ? WHERE project_id = ? AND status_id = ?',
          )
          .run(moveTo, Date.now(), projectId, statusId);
      }

      this.db
        .prepare('DELETE FROM task_statuses WHERE id = ? AND project_id = ?')
        .run(statusId, projectId);
      return true;
    });

    return run();
  }
}
