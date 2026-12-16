import type { Migration } from './types.js';

/**
 * Комментарии к задачам и загруженные вложения проекта.
 *
 * `task_comments` ссылается на задачу составным ключом `(task_id, project_id)` —
 * как и другие доменные таблицы, чтобы комментарий не мог пережить перенос
 * задачи в другой проект и не был удалён из чужого проекта.
 *
 * `project_files` — файловая система вложений (картинки и файлы, вставляемые
 * в Markdown): сам файл лежит на диске в `UPLOAD_DIR`, здесь — метаданные.
 */
export const commentsFiles: Migration = {
  id: '003',
  name: 'task_comments, project_files',
  up(db): void {
    db.exec(`
      CREATE TABLE task_comments (
        id           TEXT PRIMARY KEY,
        project_id   TEXT NOT NULL,
        task_id      TEXT NOT NULL,
        author_id    TEXT NOT NULL REFERENCES users(id),
        body_md      TEXT NOT NULL,
        created_at   INTEGER NOT NULL,
        updated_at   INTEGER NOT NULL,
        FOREIGN KEY (task_id, project_id)
          REFERENCES tasks(id, project_id) ON DELETE CASCADE
      );

      CREATE INDEX idx_task_comments_task ON task_comments(task_id, created_at);

      CREATE TABLE project_files (
        id           TEXT PRIMARY KEY,
        project_id   TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        filename     TEXT NOT NULL,
        mime         TEXT NOT NULL,
        size         INTEGER NOT NULL,
        stored_name  TEXT NOT NULL,
        uploaded_by  TEXT NOT NULL REFERENCES users(id),
        created_at   INTEGER NOT NULL
      );

      CREATE INDEX idx_project_files_project ON project_files(project_id, created_at);
    `);
  },
};
