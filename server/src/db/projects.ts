import { randomUUID } from 'node:crypto';
import type { Capability, ProjectRole } from '@sptt/shared';
import type { Db } from './sqlite.js';

export interface ProjectRow {
  id: string;
  name: string;
  prefix: string;
  /** Префикс ключей документации (`DOC-3`); см. `formatDocKey`. */
  docs_prefix: string;
  logo_file: string | null;
  logo_mime: string | null;
  logo_updated_at: number | null;
  task_counter: number;
  /** Счётчик номеров документации (как `task_counter`). */
  doc_counter: number;
  created_by: string;
  created_at: number;
  updated_at: number;
}

/** Проект в списке доступных пользователю проектов. */
export interface ProjectListItem extends ProjectRow {
  role: ProjectRole;
  task_count: number;
  document_count: number;
  member_count: number;
}

export interface MemberRow {
  project_id: string;
  user_id: string;
  role: ProjectRole;
  created_at: number;
}

/** Участник с данными пользователя и персональными грантами. */
export interface MemberInfo {
  userId: string;
  username: string;
  email: string;
  role: ProjectRole;
  createdAt: number;
  grants: Capability[];
}

/** Дефолтные колонки нового проекта (порядок = позиция). */
const DEFAULT_STATUSES: ReadonlyArray<{ name: string; isDone: boolean }> = [
  { name: 'Open', isDone: false },
  { name: 'In Progress', isDone: false },
  { name: 'Testing', isDone: false },
  { name: 'Done', isDone: true },
];

/** Дефолтные типы задач нового проекта (порядок = позиция). */
const DEFAULT_TYPES: ReadonlyArray<{ name: string; color: string }> = [
  { name: 'Задача', color: '#3B82F6' },
  { name: 'Баг', color: '#EF4444' },
  { name: 'Story', color: '#A855F7' },
  { name: 'Улучшение', color: '#22C55E' },
];

export class ProjectRepository {
  constructor(private readonly db: Db) {}

  /**
   * Создать проект со всеми дефолтами одной транзакцией: владелец, колонки,
   * типы. Список версий остаётся пустым.
   */
  create(params: { name: string; prefix: string; docsPrefix?: string; createdBy: string }): ProjectRow {
    const run = this.db.transaction((): ProjectRow => {
      const now = Date.now();
      const row: ProjectRow = {
        id: randomUUID(),
        name: params.name,
        prefix: params.prefix,
        docs_prefix: params.docsPrefix ?? 'DOC',
        logo_file: null,
        logo_mime: null,
        logo_updated_at: null,
        task_counter: 0,
        doc_counter: 0,
        created_by: params.createdBy,
        created_at: now,
        updated_at: now,
      };

      this.db
        .prepare(
          `INSERT INTO projects
             (id, name, prefix, docs_prefix, task_counter, doc_counter, created_by, created_at, updated_at)
           VALUES (@id, @name, @prefix, @docs_prefix, @task_counter, @doc_counter, @created_by, @created_at, @updated_at)`,
        )
        .run(row);

      this.db
        .prepare(
          `INSERT INTO project_members (project_id, user_id, role, created_at)
           VALUES (?, ?, 'owner', ?)`,
        )
        .run(row.id, params.createdBy, now);

      for (const [index, status] of DEFAULT_STATUSES.entries()) {
        this.db
          .prepare(
            `INSERT INTO task_statuses
               (id, project_id, name, position, is_done, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(randomUUID(), row.id, status.name, index, status.isDone ? 1 : 0, now, now);
      }

      for (const [index, type] of DEFAULT_TYPES.entries()) {
        this.db
          .prepare(
            `INSERT INTO task_types
               (id, project_id, name, color, position, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(randomUUID(), row.id, type.name, type.color, index, now, now);
      }

      return row;
    });

    return run();
  }

  findById(id: string): ProjectRow | undefined {
    return this.db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as
      | ProjectRow
      | undefined;
  }

  /** Проекты пользователя с ролью и счётчиками. */
  listForUser(userId: string): ProjectListItem[] {
    return this.db
      .prepare(
        `SELECT p.*, m.role,
                (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) AS task_count,
                (SELECT COUNT(*) FROM documents d WHERE d.project_id = p.id) AS document_count,
                (SELECT COUNT(*) FROM project_members pm WHERE pm.project_id = p.id) AS member_count
           FROM projects p
           JOIN project_members m ON m.project_id = p.id AND m.user_id = ?
          ORDER BY p.name COLLATE NOCASE`,
      )
      .all(userId) as ProjectListItem[];
  }

  update(id: string, patch: { name?: string; prefix?: string; docsPrefix?: string }): ProjectRow | undefined {
    const fields: string[] = [];
    const params: Record<string, unknown> = { id, updated_at: Date.now() };

    if (patch.name !== undefined) {
      fields.push('name = @name');
      params.name = patch.name;
    }
    if (patch.prefix !== undefined) {
      fields.push('prefix = @prefix');
      params.prefix = patch.prefix;
    }
    if (patch.docsPrefix !== undefined) {
      fields.push('docs_prefix = @docs_prefix');
      params.docs_prefix = patch.docsPrefix;
    }
    if (fields.length === 0) return this.findById(id);

    const result = this.db
      .prepare(`UPDATE projects SET ${fields.join(', ')}, updated_at = @updated_at WHERE id = @id`)
      .run(params);
    if (result.changes === 0) return undefined;
    return this.findById(id);
  }

  delete(id: string): number {
    return this.db.prepare('DELETE FROM projects WHERE id = ?').run(id).changes;
  }

  /**
   * Атомарно выдать следующий номер задачи: `UPDATE … RETURNING` возвращает
   * счётчик после инкремента. Номера не переиспользуются после удаления.
   */
  nextTaskNumber(projectId: string): number | undefined {
    const row = this.db
      .prepare(
        'UPDATE projects SET task_counter = task_counter + 1 WHERE id = ? RETURNING task_counter',
      )
      .get(projectId) as { task_counter: number } | undefined;
    return row?.task_counter;
  }

  /** Все префиксы проектов — для проверки уникальности при смене. */
  findByPrefix(prefix: string): ProjectRow | undefined {
    return this.db.prepare('SELECT * FROM projects WHERE prefix = ?').get(prefix) as
      | ProjectRow
      | undefined;
  }
}

export class MemberRepository {
  constructor(private readonly db: Db) {}

  findRole(projectId: string, userId: string): ProjectRole | undefined {
    const row = this.db
      .prepare('SELECT role FROM project_members WHERE project_id = ? AND user_id = ?')
      .get(projectId, userId) as { role: ProjectRole } | undefined;
    return row?.role;
  }

  isMember(projectId: string, userId: string): boolean {
    return this.findRole(projectId, userId) !== undefined;
  }

  /** Персональные гранты участника (роль `member`). */
  getGrants(projectId: string, userId: string): Capability[] {
    const rows = this.db
      .prepare(
        'SELECT capability FROM project_member_permissions WHERE project_id = ? AND user_id = ?',
      )
      .all(projectId, userId) as Array<{ capability: Capability }>;
    return rows.map((row) => row.capability);
  }

  list(projectId: string): MemberInfo[] {
    const members = this.db
      .prepare(
        `SELECT m.user_id, m.role, m.created_at, u.username, u.email
           FROM project_members m
           JOIN users u ON u.id = m.user_id
          WHERE m.project_id = ?
          ORDER BY CASE m.role
                     WHEN 'owner' THEN 0
                     WHEN 'admin' THEN 1
                     WHEN 'member' THEN 2
                     ELSE 3
                   END,
                   u.username COLLATE NOCASE`,
      )
      .all(projectId) as Array<{
      user_id: string;
      role: ProjectRole;
      created_at: number;
      username: string;
      email: string;
    }>;

    return members.map((row) => ({
      userId: row.user_id,
      username: row.username,
      email: row.email,
      role: row.role,
      createdAt: row.created_at,
      grants: this.getGrants(projectId, row.user_id),
    }));
  }

  add(projectId: string, userId: string, role: ProjectRole): void {
    this.db
      .prepare(
        'INSERT INTO project_members (project_id, user_id, role, created_at) VALUES (?, ?, ?, ?)',
      )
      .run(projectId, userId, role, Date.now());
  }

  updateRole(projectId: string, userId: string, role: ProjectRole): number {
    return this.db
      .prepare('UPDATE project_members SET role = ? WHERE project_id = ? AND user_id = ?')
      .run(role, projectId, userId).changes;
  }

  remove(projectId: string, userId: string): number {
    return this.db
      .prepare('DELETE FROM project_members WHERE project_id = ? AND user_id = ?')
      .run(projectId, userId).changes;
  }

  /**
   * Передача владения одной транзакцией: старый владелец → `admin`, новый →
   * `owner`. Частичный уникальный индекс гарантирует единственного владельца.
   */
  transferOwner(projectId: string, fromUserId: string, toUserId: string): boolean {
    const run = this.db.transaction((): boolean => {
      const fromRole = this.findRole(projectId, fromUserId);
      const toRole = this.findRole(projectId, toUserId);
      if (fromRole !== 'owner' || toRole === undefined || toRole === 'owner') return false;

      const now = Date.now();
      this.db
        .prepare(
          'UPDATE project_members SET role = ?, created_at = ? WHERE project_id = ? AND user_id = ?',
        )
        .run('admin', now, projectId, fromUserId);
      this.db
        .prepare(
          'UPDATE project_members SET role = ?, created_at = ? WHERE project_id = ? AND user_id = ?',
        )
        .run('owner', now, projectId, toUserId);
      return true;
    });

    return run();
  }

  /** Перезаписать гранты участника (для роли `member`). */
  setGrants(
    projectId: string,
    userId: string,
    capabilities: readonly Capability[],
    grantedBy: string,
  ): void {
    const run = this.db.transaction((): void => {
      this.db
        .prepare(
          'DELETE FROM project_member_permissions WHERE project_id = ? AND user_id = ?',
        )
        .run(projectId, userId);

      const now = Date.now();
      for (const capability of new Set(capabilities)) {
        this.db
          .prepare(
            `INSERT INTO project_member_permissions
               (project_id, user_id, capability, granted_by, granted_at)
             VALUES (?, ?, ?, ?, ?)`,
          )
          .run(projectId, userId, capability, grantedBy, now);
      }
    });

    run();
  }

  /** Может ли участник быть исполнителем задачи. */
  canBeAssignee(projectId: string, userId: string): boolean {
    const role = this.findRole(projectId, userId);
    return role === 'owner' || role === 'admin' || role === 'member';
  }
}
