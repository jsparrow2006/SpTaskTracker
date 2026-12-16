import type { Migration } from './types.js';

/**
 * Привязка загруженных файлов к задачам и документам.
 *
 * Файл принадлежит проекту (`project_files`); эти таблицы — связи «какой файл
 * прикреплён к задаче/документу явно». Файлы, лишь упомянутые в Markdown
 * описания/статьи, в эти таблицы не попадают — они выводятся из текста
 * на лету (см. `FileRepository.listForTask`).
 *
 * Каскад: удаление задачи/документа удаляет только привязку, сам файл
 * остаётся в проекте (на него может ссылаться другой контент).
 */
export const filesLinks: Migration = {
  id: '004',
  name: 'task_files, document_files',
  up(db): void {
    db.exec(`
      CREATE TABLE task_files (
        task_id      TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        file_id      TEXT NOT NULL REFERENCES project_files(id) ON DELETE CASCADE,
        attached_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
        attached_at  INTEGER NOT NULL,
        PRIMARY KEY (task_id, file_id)
      );

      CREATE INDEX idx_task_files_file ON task_files(file_id);

      CREATE TABLE document_files (
        document_id  TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        file_id      TEXT NOT NULL REFERENCES project_files(id) ON DELETE CASCADE,
        attached_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
        attached_at  INTEGER NOT NULL,
        PRIMARY KEY (document_id, file_id)
      );

      CREATE INDEX idx_document_files_file ON document_files(file_id);
    `);
  },
};
