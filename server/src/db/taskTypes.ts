import { randomUUID } from 'node:crypto';
import type { Db } from './sqlite.js';

export interface TypeRow {
  id: string;
  project_id: string;
  name: string;
  color: string;
  position: number;
  created_at: number;
  updated_at: number;
}

export class TypeRepository {
  constructor(private readonly db: Db) {}

  list(projectId: string): TypeRow[] {
    return this.db
      .prepare('SELECT * FROM task_types WHERE project_id = ? ORDER BY position, created_at')
      .all(projectId) as TypeRow[];
  }

  findById(projectId: string, typeId: string): TypeRow | undefined {
    return this.db
      .prepare('SELECT * FROM task_types WHERE id = ? AND project_id = ?')
      .get(typeId, projectId) as TypeRow | undefined;
  }

  /** Первый тип проекта — дефолт при быстром создании задачи. */
  findFirst(projectId: string): TypeRow | undefined {
    return this.db
      .prepare(
        'SELECT * FROM task_types WHERE project_id = ? ORDER BY position, created_at LIMIT 1',
      )
      .get(projectId) as TypeRow | undefined;
  }

  count(projectId: string): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS n FROM task_types WHERE project_id = ?')
      .get(projectId) as { n: number };
    return row.n;
  }

  create(projectId: string, params: { name: string; color: string }): TypeRow {
    const run = this.db.transaction((): TypeRow => {
      const now = Date.now();
      const max = this.db
        .prepare('SELECT COALESCE(MAX(position), -1) AS p FROM task_types WHERE project_id = ?')
        .get(projectId) as { p: number };
      const row: TypeRow = {
        id: randomUUID(),
        project_id: projectId,
        name: params.name,
        color: params.color,
        position: max.p + 1,
        created_at: now,
        updated_at: now,
      };
      this.db
        .prepare(
          `INSERT INTO task_types (id, project_id, name, color, position, created_at, updated_at)
           VALUES (@id, @project_id, @name, @color, @position, @created_at, @updated_at)`,
        )
        .run(row);
      return row;
    });

    return run();
  }

  update(
    projectId: string,
    typeId: string,
    patch: { name?: string; color?: string },
  ): TypeRow | undefined {
    const fields: string[] = [];
    const params: Record<string, unknown> = { id: typeId, project_id: projectId, updated_at: Date.now() };

    if (patch.name !== undefined) {
      fields.push('name = @name');
      params.name = patch.name;
    }
    if (patch.color !== undefined) {
      fields.push('color = @color');
      params.color = patch.color;
    }
    if (fields.length === 0) return this.findById(projectId, typeId);

    const result = this.db
      .prepare(
        `UPDATE task_types SET ${fields.join(', ')}, updated_at = @updated_at
          WHERE id = @id AND project_id = @project_id`,
      )
      .run(params);
    if (result.changes === 0) return undefined;
    return this.findById(projectId, typeId);
  }

  reorder(projectId: string, ids: readonly string[]): void {
    const run = this.db.transaction((): void => {
      const now = Date.now();
      ids.forEach((id, index) => {
        this.db
          .prepare('UPDATE task_types SET position = ?, updated_at = ? WHERE id = ? AND project_id = ?')
          .run(index, now, id, projectId);
      });
    });
    run();
  }

  /**
   * Удалить тип, заменив его у задач на `reassignTo` (если есть задачи).
   * Последний тип удаляться не может.
   */
  delete(projectId: string, typeId: string, reassignTo?: string): boolean {
    const run = this.db.transaction((): boolean => {
      const type = this.findById(projectId, typeId);
      if (!type) return false;
      if (this.count(projectId) <= 1) return false;

      const taskCount = this.db
        .prepare('SELECT COUNT(*) AS n FROM tasks WHERE project_id = ? AND type_id = ?')
        .get(projectId, typeId) as { n: number };

      if (taskCount.n > 0) {
        if (!reassignTo || reassignTo === typeId) return false;
        const target = this.findById(projectId, reassignTo);
        if (!target) return false;

        this.db
          .prepare(
            'UPDATE tasks SET type_id = ?, updated_at = ? WHERE project_id = ? AND type_id = ?',
          )
          .run(reassignTo, Date.now(), projectId, typeId);
      }

      this.db
        .prepare('DELETE FROM task_types WHERE id = ? AND project_id = ?')
        .run(typeId, projectId);
      return true;
    });

    return run();
  }
}
