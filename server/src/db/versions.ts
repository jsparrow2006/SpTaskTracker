import { randomUUID } from 'node:crypto';
import type { Db } from './sqlite.js';

export type VersionStatus = 'development' | 'released';

export interface VersionRow {
  id: string;
  project_id: string;
  name: string;
  status: VersionStatus;
  release_date: string | null;
  created_by: string;
  created_at: number;
  updated_at: number;
}

export class VersionRepository {
  constructor(private readonly db: Db) {}

  list(projectId: string): VersionRow[] {
    return this.db
      .prepare('SELECT * FROM versions WHERE project_id = ? ORDER BY name COLLATE NOCASE')
      .all(projectId) as VersionRow[];
  }

  findById(projectId: string, versionId: string): VersionRow | undefined {
    return this.db
      .prepare('SELECT * FROM versions WHERE id = ? AND project_id = ?')
      .get(versionId, projectId) as VersionRow | undefined;
  }

  count(projectId: string): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS n FROM versions WHERE project_id = ?')
      .get(projectId) as { n: number };
    return row.n;
  }

  create(
    projectId: string,
    params: {
      name: string;
      status?: VersionStatus;
      releaseDate?: string | null;
      createdBy: string;
    },
  ): VersionRow {
    const now = Date.now();
    const row: VersionRow = {
      id: randomUUID(),
      project_id: projectId,
      name: params.name,
      status: params.status ?? 'development',
      release_date: params.releaseDate ?? null,
      created_by: params.createdBy,
      created_at: now,
      updated_at: now,
    };
    this.db
      .prepare(
        `INSERT INTO versions
           (id, project_id, name, status, release_date, created_by, created_at, updated_at)
         VALUES (@id, @project_id, @name, @status, @release_date, @created_by, @created_at, @updated_at)`,
      )
      .run(row);
    return row;
  }

  update(
    projectId: string,
    versionId: string,
    patch: { name?: string; status?: VersionStatus; releaseDate?: string | null },
  ): VersionRow | undefined {
    const fields: string[] = [];
    const params: Record<string, unknown> = { id: versionId, project_id: projectId, updated_at: Date.now() };

    if (patch.name !== undefined) {
      fields.push('name = @name');
      params.name = patch.name;
    }
    if (patch.status !== undefined) {
      fields.push('status = @status');
      params.status = patch.status;
    }
    if (patch.releaseDate !== undefined) {
      fields.push('release_date = @release_date');
      params.release_date = patch.releaseDate;
    }
    if (fields.length === 0) return this.findById(projectId, versionId);

    const result = this.db
      .prepare(
        `UPDATE versions SET ${fields.join(', ')}, updated_at = @updated_at
          WHERE id = @id AND project_id = @project_id`,
      )
      .run(params);
    if (result.changes === 0) return undefined;
    return this.findById(projectId, versionId);
  }

  /** Сколько задач привязано к версии — для подтверждения удаления. */
  countTasks(projectId: string, versionId: string): number {
    const row = this.db
      .prepare(
        'SELECT COUNT(*) AS n FROM tasks WHERE project_id = ? AND version_id = ?',
      )
      .get(projectId, versionId) as { n: number };
    return row.n;
  }

  /**
   * Удалить версию: в одной транзакции у всех её задач `version_id` становится
   * `NULL` («без версии»), затем версия удаляется. Задачи не удаляются.
   */
  delete(projectId: string, versionId: string): boolean {
    const run = this.db.transaction((): boolean => {
      const version = this.findById(projectId, versionId);
      if (!version) return false;

      this.db
        .prepare(
          'UPDATE tasks SET version_id = NULL, updated_at = ? WHERE project_id = ? AND version_id = ?',
        )
        .run(Date.now(), projectId, versionId);

      const result = this.db
        .prepare('DELETE FROM versions WHERE id = ? AND project_id = ?')
        .run(versionId, projectId);
      return result.changes > 0;
    });

    return run();
  }
}
