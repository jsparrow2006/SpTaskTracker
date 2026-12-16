import { randomUUID } from 'node:crypto';
import type { Db } from './sqlite.js';

export interface CommentRow {
  id: string;
  project_id: string;
  task_id: string;
  author_id: string;
  body_md: string;
  created_at: number;
  updated_at: number;
}

/** Комментарий с именем автора — для DTO без лишних JOIN в роутах. */
export interface CommentWithAuthor extends CommentRow {
  author_username: string;
}

export class CommentRepository {
  constructor(private readonly db: Db) {}

  listForTask(projectId: string, taskId: string): CommentWithAuthor[] {
    return this.db
      .prepare(
        `SELECT c.*, u.username AS author_username
           FROM task_comments c
           JOIN users u ON u.id = c.author_id
          WHERE c.project_id = ? AND c.task_id = ?
          ORDER BY c.created_at ASC`,
      )
      .all(projectId, taskId) as CommentWithAuthor[];
  }

  findById(projectId: string, commentId: string): CommentRow | undefined {
    return this.db
      .prepare('SELECT * FROM task_comments WHERE id = ? AND project_id = ?')
      .get(commentId, projectId) as CommentRow | undefined;
  }

  create(
    projectId: string,
    params: { taskId: string; authorId: string; bodyMd: string },
  ): CommentRow {
    const now = Date.now();
    const row: CommentRow = {
      id: randomUUID(),
      project_id: projectId,
      task_id: params.taskId,
      author_id: params.authorId,
      body_md: params.bodyMd,
      created_at: now,
      updated_at: now,
    };
    this.db
      .prepare(
        `INSERT INTO task_comments (id, project_id, task_id, author_id, body_md, created_at, updated_at)
         VALUES (@id, @project_id, @task_id, @author_id, @body_md, @created_at, @updated_at)`,
      )
      .run(row);
    return row;
  }

  updateBody(projectId: string, commentId: string, bodyMd: string): CommentRow | undefined {
    const existing = this.findById(projectId, commentId);
    if (!existing) return undefined;
    const updated: CommentRow = { ...existing, body_md: bodyMd, updated_at: Date.now() };
    this.db
      .prepare('UPDATE task_comments SET body_md = ?, updated_at = ? WHERE id = ? AND project_id = ?')
      .run(bodyMd, updated.updated_at, commentId, projectId);
    return updated;
  }

  delete(projectId: string, commentId: string): boolean {
    const result = this.db
      .prepare('DELETE FROM task_comments WHERE id = ? AND project_id = ?')
      .run(commentId, projectId);
    return result.changes > 0;
  }
}
