import type { Db } from './sqlite.js';

export interface FileRow {
  id: string;
  project_id: string;
  filename: string;
  mime: string;
  size: number;
  stored_name: string;
  uploaded_by: string;
  created_at: number;
}

/** Метаданные загруженных вложений (сам файл лежит в `UPLOAD_DIR`). */
export class FileRepository {
  constructor(private readonly db: Db) {}

  create(row: FileRow): FileRow {
    this.db
      .prepare(
        `INSERT INTO project_files (id, project_id, filename, mime, size, stored_name, uploaded_by, created_at)
         VALUES (@id, @project_id, @filename, @mime, @size, @stored_name, @uploaded_by, @created_at)`,
      )
      .run(row);
    return row;
  }

  findById(projectId: string, fileId: string): FileRow | undefined {
    return this.db
      .prepare('SELECT * FROM project_files WHERE id = ? AND project_id = ?')
      .get(fileId, projectId) as FileRow | undefined;
  }

  /**
   * Идентификаторы файлов проекта, упомянутых в Markdown-тексте как
   * `![...](/api/projects/<id>/files/<fileId>)` или `[...](...)`.
   */
  idsMentionedIn(projectId: string, markdown: string): string[] {
    const pattern = new RegExp(`/api/projects/${projectId}/files/([0-9a-f-]{36})`, 'gi');
    const ids = new Set<string>();
    for (const match of markdown.matchAll(pattern)) {
      const id = match[1];
      if (id) ids.add(id.toLowerCase());
    }
    return [...ids];
  }

  /** Привязать файл к задаче (идемпотентно). */
  attachTask(taskId: string, fileId: string, userId: string): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO task_files (task_id, file_id, attached_by, attached_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(taskId, fileId, userId, Date.now());
  }

  detachTask(taskId: string, fileId: string): boolean {
    return this.db.prepare('DELETE FROM task_files WHERE task_id = ? AND file_id = ?').run(taskId, fileId).changes > 0;
  }

  /** Привязать файл к документу (идемпотентно). */
  attachDocument(documentId: string, fileId: string, userId: string): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO document_files (document_id, file_id, attached_by, attached_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(documentId, fileId, userId, Date.now());
  }

  detachDocument(documentId: string, fileId: string): boolean {
    return this.db
      .prepare('DELETE FROM document_files WHERE document_id = ? AND file_id = ?')
      .run(documentId, fileId).changes > 0;
  }

  /**
   * Файлы задачи: явно прикреплённые (`attached`) + упомянутые в описании.
   * Сортировка — по дате загрузки.
   */
  listForTask(projectId: string, taskId: string, descriptionMd: string): Array<FileRow & { attached: boolean }> {
    return this.collect(projectId, this.idsMentionedIn(projectId, descriptionMd), this.attachedIds('task_files', 'task_id', taskId));
  }

  /** Файлы документа: явно прикреплённые + упомянутые в содержимом. */
  listForDocument(projectId: string, documentId: string, contentMd: string): Array<FileRow & { attached: boolean }> {
    return this.collect(projectId, this.idsMentionedIn(projectId, contentMd), this.attachedIds('document_files', 'document_id', documentId));
  }

  private attachedIds(table: 'task_files' | 'document_files', column: string, ownerId: string): Set<string> {
    const rows = this.db.prepare(`SELECT file_id FROM ${table} WHERE ${column} = ?`).all(ownerId) as Array<{ file_id: string }>;
    return new Set(rows.map((row) => row.file_id));
  }

  private collect(
    projectId: string,
    mentioned: string[],
    attached: Set<string>,
  ): Array<FileRow & { attached: boolean }> {
    const ids = new Set([...mentioned, ...attached]);
    if (ids.size === 0) return [];
    const placeholders = [...ids].map(() => '?').join(', ');
    const rows = this.db
      .prepare(`SELECT * FROM project_files WHERE project_id = ? AND id IN (${placeholders})`)
      .all(projectId, ...ids) as FileRow[];
    return rows
      .map((row) => ({ ...row, attached: attached.has(row.id) }))
      .sort((a, b) => a.created_at - b.created_at);
  }
}
