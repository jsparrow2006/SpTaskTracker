import { randomUUID } from 'node:crypto';
import type { Db } from './sqlite.js';
import type { StatusRepository } from './statuses.js';
import type { TypeRepository } from './taskTypes.js';
import type { VersionRepository } from './versions.js';

export interface TaskRow {
  id: string;
  project_id: string;
  number: number;
  title: string;
  description_md: string;
  status_id: string;
  type_id: string;
  parent_task_id: string | null;
  version_id: string | null;
  assignee_id: string | null;
  created_by: string;
  position: number;
  created_at: number;
  updated_at: number;
}

/** Компактный элемент для доски и списка. */
export interface TaskListItem extends TaskRow {
  parent_number: number | null;
  parent_title: string | null;
  subtask_count: number;
  /** Сабтаски в колонках с `is_done = 1` — прогресс родителя. */
  done_subtask_count: number;
  document_count: number;
}

export interface CreateTaskParams {
  projectId: string;
  title: string;
  descriptionMd?: string;
  statusId?: string;
  typeId?: string;
  parentId?: string | null;
  versionId?: string | null;
  assigneeId?: string | null;
  createdBy: string;
}

export interface UpdateTaskParams {
  title?: string;
  descriptionMd?: string;
  statusId?: string;
  typeId?: string;
  versionId?: string | null;
  assigneeId?: string | null;
}

export class TaskRepository {
  constructor(
    private readonly db: Db,
    private readonly statuses: StatusRepository,
    private readonly types: TypeRepository,
    private readonly versions: VersionRepository,
  ) {}

  listForProject(projectId: string): TaskListItem[] {
    return this.db
      .prepare(
        `SELECT t.*,
                p.number AS parent_number,
                p.title AS parent_title,
                (SELECT COUNT(*) FROM tasks c WHERE c.parent_task_id = t.id) AS subtask_count,
                (SELECT COUNT(*) FROM tasks c
                   JOIN task_statuses s ON s.id = c.status_id
                  WHERE c.parent_task_id = t.id AND s.is_done = 1) AS done_subtask_count,
                (SELECT COUNT(*) FROM task_documents td WHERE td.task_id = t.id) AS document_count
           FROM tasks t
           LEFT JOIN tasks p ON p.id = t.parent_task_id
          WHERE t.project_id = ?
          ORDER BY t.status_id, t.position, t.number`,
      )
      .all(projectId) as TaskListItem[];
  }

  findById(projectId: string, taskId: string): TaskRow | undefined {
    return this.db
      .prepare('SELECT * FROM tasks WHERE id = ? AND project_id = ?')
      .get(taskId, projectId) as TaskRow | undefined;
  }

  listSubtasks(parentId: string): TaskListItem[] {
    return this.db
      .prepare(
        `SELECT t.*,
                p.number AS parent_number,
                p.title AS parent_title,
                (SELECT COUNT(*) FROM tasks c WHERE c.parent_task_id = t.id) AS subtask_count,
                (SELECT COUNT(*) FROM tasks c
                   JOIN task_statuses s ON s.id = c.status_id
                  WHERE c.parent_task_id = t.id AND s.is_done = 1) AS done_subtask_count,
                (SELECT COUNT(*) FROM task_documents td WHERE td.task_id = t.id) AS document_count
           FROM tasks t
           LEFT JOIN tasks p ON p.id = t.parent_task_id
          WHERE t.parent_task_id = ?
          ORDER BY t.position, t.number`,
      )
      .all(parentId) as TaskListItem[];
  }

  countSubtasks(parentId: string): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS n FROM tasks WHERE parent_task_id = ?')
      .get(parentId) as { n: number };
    return row.n;
  }

  /**
   * Создать задачу или сабтаску одной транзакцией: выдать номер, валидировать
   * связи (все — того же проекта), вставить в конец колонки.
   */
  create(params: CreateTaskParams): TaskRow {
    const run = this.db.transaction((): TaskRow => {
      const { projectId } = params;
      const now = Date.now();

      const number = this.nextNumber(projectId);
      if (number === undefined) throw new Error(`Проект не найден: ${projectId}`);

      let statusId = params.statusId;
      let parent: TaskRow | undefined;
      if (params.parentId) {
        parent = this.findById(projectId, params.parentId);
        if (!parent) throw new Error('Родительская задача не найдена');
        if (parent.parent_task_id) throw new Error('Сабтаска не может иметь своих сабтасок');
        statusId ??= parent.status_id;
      }

      const status = statusId
        ? this.statuses.findById(projectId, statusId)
        : this.statuses.findFirst(projectId);
      if (!status) throw new Error('Колонка не найдена');

      const type = params.typeId
        ? this.types.findById(projectId, params.typeId)
        : this.types.findFirst(projectId);
      if (!type) throw new Error('Тип не найден');

      let versionId: string | null = params.versionId ?? null;
      if (versionId) {
        const version = this.versions.findById(projectId, versionId);
        if (!version) throw new Error('Версия не найдена');
        versionId = version.id;
      }

      let assigneeId: string | null = params.assigneeId ?? null;
      if (assigneeId && !this.canBeAssignee(projectId, assigneeId)) {
        throw new Error('Исполнитель не является участником проекта');
      }

      const max = this.db
        .prepare(
          'SELECT COALESCE(MAX(position), -1) AS p FROM tasks WHERE project_id = ? AND status_id = ?',
        )
        .get(projectId, status.id) as { p: number };

      const row: TaskRow = {
        id: randomUUID(),
        project_id: projectId,
        number,
        title: params.title,
        description_md: params.descriptionMd ?? '',
        status_id: status.id,
        type_id: type.id,
        parent_task_id: parent?.id ?? null,
        version_id: versionId,
        assignee_id: assigneeId,
        created_by: params.createdBy,
        position: max.p + 1,
        created_at: now,
        updated_at: now,
      };

      this.db
        .prepare(
          `INSERT INTO tasks
             (id, project_id, number, title, description_md, status_id, type_id,
              parent_task_id, version_id, assignee_id, created_by, position,
              created_at, updated_at)
           VALUES
             (@id, @project_id, @number, @title, @description_md, @status_id, @type_id,
              @parent_task_id, @version_id, @assignee_id, @created_by, @position,
              @created_at, @updated_at)`,
        )
        .run(row);

      return row;
    });

    return run();
  }

  update(projectId: string, taskId: string, patch: UpdateTaskParams): TaskRow | undefined {
    const run = this.db.transaction((): TaskRow | undefined => {
      const task = this.findById(projectId, taskId);
      if (!task) return undefined;

      const fields: string[] = [];
      const params: Record<string, unknown> = { id: taskId, project_id: projectId, updated_at: Date.now() };

      if (patch.title !== undefined) {
        fields.push('title = @title');
        params.title = patch.title;
      }
      if (patch.descriptionMd !== undefined) {
        fields.push('description_md = @description_md');
        params.description_md = patch.descriptionMd;
      }
      if (patch.statusId !== undefined) {
        const status = this.statuses.findById(projectId, patch.statusId);
        if (!status) throw new Error('Колонка не найдена');
        fields.push('status_id = @status_id');
        params.status_id = status.id;
      }
      if (patch.typeId !== undefined) {
        const type = this.types.findById(projectId, patch.typeId);
        if (!type) throw new Error('Тип не найден');
        fields.push('type_id = @type_id');
        params.type_id = type.id;
      }
      if (patch.versionId !== undefined) {
        if (patch.versionId === null) {
          fields.push('version_id = NULL');
        } else {
          const version = this.versions.findById(projectId, patch.versionId);
          if (!version) throw new Error('Версия не найдена');
          fields.push('version_id = @version_id');
          params.version_id = version.id;
        }
      }
      if (patch.assigneeId !== undefined) {
        if (patch.assigneeId === null) {
          fields.push('assignee_id = NULL');
        } else {
          if (!this.canBeAssignee(projectId, patch.assigneeId)) {
            throw new Error('Исполнитель не является участником проекта');
          }
          fields.push('assignee_id = @assignee_id');
          params.assignee_id = patch.assigneeId;
        }
      }

      if (fields.length === 0) return task;

      // Смена колонки через PATCH не меняет позицию: позиция пересчитывается
      // только через `move` (drag-and-drop), чтобы порядок был детерминированным.
      this.db
        .prepare(
          `UPDATE tasks SET ${fields.join(', ')}, updated_at = @updated_at
            WHERE id = @id AND project_id = @project_id`,
        )
        .run(params);

      return this.findById(projectId, taskId);
    });

    return run();
  }

  /**
   * Переместить карточку: исключить из текущей колонки, вставить в целевую по
   * `index` (среди всех карточек колонки — корневых и сабтасок вместе) и
   * перенумеровать обе колонки 0..n-1 в одной транзакции.
   */
  move(projectId: string, taskId: string, params: { statusId: string; index: number }): TaskRow | undefined {
    const run = this.db.transaction((): TaskRow | undefined => {
      const task = this.findById(projectId, taskId);
      if (!task) return undefined;
      const targetStatus = this.statuses.findById(projectId, params.statusId);
      if (!targetStatus) throw new Error('Колонка не найдена');

      const now = Date.now();
      const sourceId = task.status_id;
      const targetId = targetStatus.id;

      const loadColumn = (statusId: string): TaskRow[] =>
        this.db
          .prepare(
            'SELECT * FROM tasks WHERE project_id = ? AND status_id = ? ORDER BY position, number',
          )
          .all(projectId, statusId) as TaskRow[];

      const writeColumn = (statusId: string, tasks: readonly TaskRow[]): void => {
        tasks.forEach((item, index) => {
          this.db
            .prepare(
              'UPDATE tasks SET position = ?, updated_at = ? WHERE id = ? AND project_id = ?',
            )
            .run(index, now, item.id, projectId);
        });
      };

      if (sourceId === targetId) {
        const column = loadColumn(sourceId).filter((item) => item.id !== taskId);
        const index = Math.max(0, Math.min(params.index, column.length));
        column.splice(index, 0, task);
        writeColumn(sourceId, column);
      } else {
        const source = loadColumn(sourceId).filter((item) => item.id !== taskId);
        writeColumn(sourceId, source);

        const target = loadColumn(targetId).filter((item) => item.id !== taskId);
        const index = Math.max(0, Math.min(params.index, target.length));
        target.splice(index, 0, { ...task, status_id: targetId });
        writeColumn(targetId, target);

        this.db
          .prepare(
            'UPDATE tasks SET status_id = ?, updated_at = ? WHERE id = ? AND project_id = ?',
          )
          .run(targetId, now, taskId, projectId);
      }

      return this.findById(projectId, taskId);
    });

    return run();
  }

  /** Удалить задачу: сабтаски и связи с документами удаляются каскадом. */
  delete(projectId: string, taskId: string): boolean {
    return (
      this.db
        .prepare('DELETE FROM tasks WHERE id = ? AND project_id = ?')
        .run(taskId, projectId).changes > 0
    );
  }

  private nextNumber(projectId: string): number | undefined {
    const row = this.db
      .prepare(
        'UPDATE projects SET task_counter = task_counter + 1 WHERE id = ? RETURNING task_counter',
      )
      .get(projectId) as { task_counter: number } | undefined;
    return row?.task_counter;
  }

  private canBeAssignee(projectId: string, userId: string): boolean {
    const row = this.db
      .prepare(
        `SELECT role FROM project_members
          WHERE project_id = ? AND user_id = ? AND role IN ('owner','admin','member')`,
      )
      .get(projectId, userId) as { role: string } | undefined;
    return row !== undefined;
  }
}
