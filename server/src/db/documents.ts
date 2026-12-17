import { randomUUID } from 'node:crypto';
import type { Db } from './sqlite.js';

export interface DocumentRow {
  id: string;
  project_id: string;
  /** Номер документации в проекте (выдаётся при создании, не переиспользуется). */
  number: number;
  /** Раздел документации; `null` — без раздела. */
  section_id: string | null;
  title: string;
  content_md: string;
  version: number;
  created_by: string;
  updated_by: string | null;
  created_at: number;
  updated_at: number;
}

/** Список статей без `content_md`. */
export interface DocumentListItem {
  id: string;
  project_id: string;
  number: number;
  section_id: string | null;
  title: string;
  version: number;
  created_by: string;
  updated_by: string | null;
  created_at: number;
  updated_at: number;
}

export interface AttachedDocumentRow {
  task_id: string;
  document_id: string;
  attached_by: string | null;
  attached_at: number;
  number: number;
  title: string;
  version: number;
}

export class DocumentRepository {
  constructor(private readonly db: Db) {}

  list(projectId: string): DocumentListItem[] {
    return this.db
      .prepare(
        `SELECT id, project_id, number, section_id, title, version, created_by, updated_by, created_at, updated_at
           FROM documents
          WHERE project_id = ?
          ORDER BY updated_at DESC`,
      )
      .all(projectId) as DocumentListItem[];
  }

  findById(projectId: string, documentId: string): DocumentRow | undefined {
    return this.db
      .prepare('SELECT * FROM documents WHERE id = ? AND project_id = ?')
      .get(documentId, projectId) as DocumentRow | undefined;
  }

  create(
    projectId: string,
    params: { title: string; contentMd?: string; sectionId?: string | null; createdBy: string },
  ): DocumentRow {
    const run = this.db.transaction((): DocumentRow => {
      const number = this.nextNumber(projectId);
      if (number === undefined) throw new Error('Проект не найден');
      if (params.sectionId) this.requireSection(projectId, params.sectionId);

      const now = Date.now();
      const row: DocumentRow = {
        id: randomUUID(),
        project_id: projectId,
        number,
        section_id: params.sectionId ?? null,
        title: params.title,
        content_md: params.contentMd ?? '',
        version: 1,
        created_by: params.createdBy,
        updated_by: params.createdBy,
        created_at: now,
        updated_at: now,
      };
      this.db
        .prepare(
          `INSERT INTO documents
             (id, project_id, number, section_id, title, content_md, version, created_by, updated_by, created_at, updated_at)
           VALUES
             (@id, @project_id, @number, @section_id, @title, @content_md, @version, @created_by, @updated_by,
              @created_at, @updated_at)`,
        )
        .run(row);
      return row;
    });

    return run();
  }

  /**
   * Атомарно выдать следующий номер документации: `UPDATE … RETURNING`
   * возвращает счётчик после инкремента. Номера не переиспользуются после
   * удаления (как у задач).
   */
  private nextNumber(projectId: string): number | undefined {
    const row = this.db
      .prepare(
        'UPDATE projects SET doc_counter = doc_counter + 1 WHERE id = ? RETURNING doc_counter',
      )
      .get(projectId) as { doc_counter: number } | undefined;
    return row?.doc_counter;
  }

  /** Раздел должен принадлежать проекту; иначе — ошибка для HTTP 400. */
  private requireSection(projectId: string, sectionId: string): void {
    const section = this.db
      .prepare('SELECT id FROM document_sections WHERE id = ? AND project_id = ?')
      .get(sectionId, projectId) as { id: string } | undefined;
    if (!section) throw new Error('Раздел документации не найден');
  }

  /**
   * Оптимистическая блокировка: `expectedVersion` должен совпасть с текущей
   * версией статьи, иначе — конфликт (вызывающий код отдаёт 409).
   *
   * `sectionId`: `undefined` — не менять раздел, `null` — убрать из раздела.
   */
  update(
    projectId: string,
    documentId: string,
    params: {
      title: string;
      contentMd: string;
      sectionId?: string | null;
      expectedVersion: number;
      updatedBy: string;
    },
  ): DocumentRow | undefined {
    const run = this.db.transaction((): DocumentRow | undefined => {
      const current = this.findById(projectId, documentId);
      if (!current) return undefined;
      if (current.version !== params.expectedVersion) {
        throw new VersionConflictError(current);
      }
      if (params.sectionId) this.requireSection(projectId, params.sectionId);

      const sectionId = params.sectionId === undefined ? current.section_id : params.sectionId;
      const now = Date.now();
      this.db
        .prepare(
          `UPDATE documents
              SET title = ?, content_md = ?, section_id = ?, version = version + 1,
                  updated_by = ?, updated_at = ?
            WHERE id = ? AND project_id = ? AND version = ?`,
        )
        .run(
          params.title,
          params.contentMd,
          sectionId,
          params.updatedBy,
          now,
          documentId,
          projectId,
          params.expectedVersion,
        );

      return this.findById(projectId, documentId);
    });

    return run();
  }

  delete(projectId: string, documentId: string): boolean {
    return (
      this.db
        .prepare('DELETE FROM documents WHERE id = ? AND project_id = ?')
        .run(documentId, projectId).changes > 0
    );
  }

  /** Прикрепить статью к задаче; повторное прикрепление идемпотентно. */
  attach(projectId: string, taskId: string, documentId: string, attachedBy: string): boolean {
    const run = this.db.transaction((): boolean => {
      const task = this.db
        .prepare('SELECT id FROM tasks WHERE id = ? AND project_id = ?')
        .get(taskId, projectId) as { id: string } | undefined;
      if (!task) return false;

      const document = this.findById(projectId, documentId);
      if (!document) return false;

      const result = this.db
        .prepare(
          `INSERT OR IGNORE INTO task_documents (task_id, document_id, attached_by, attached_at)
           VALUES (?, ?, ?, ?)`,
        )
        .run(taskId, documentId, attachedBy, Date.now());
      return result.changes > 0;
    });

    return run();
  }

  detach(projectId: string, taskId: string, documentId: string): boolean {
    const task = this.db
      .prepare('SELECT id FROM tasks WHERE id = ? AND project_id = ?')
      .get(taskId, projectId) as { id: string } | undefined;
    if (!task) return false;

    return (
      this.db
        .prepare('DELETE FROM task_documents WHERE task_id = ? AND document_id = ?')
        .run(taskId, documentId).changes > 0
    );
  }

  listForTask(taskId: string): AttachedDocumentRow[] {
    return this.db
      .prepare(
        `SELECT td.task_id, td.document_id, td.attached_by, td.attached_at,
                d.number, d.title, d.version
           FROM task_documents td
           JOIN documents d ON d.id = td.document_id
          WHERE td.task_id = ?
          ORDER BY d.title COLLATE NOCASE`,
      )
      .all(taskId) as AttachedDocumentRow[];
  }
}

/** Сигнализирует устаревшую версию статьи (HTTP 409). */
export class VersionConflictError extends Error {
  readonly current: DocumentRow;

  constructor(current: DocumentRow) {
    super(`Документ уже изменён (текущая версия ${current.version})`);
    this.name = 'VersionConflictError';
    this.current = current;
  }
}
