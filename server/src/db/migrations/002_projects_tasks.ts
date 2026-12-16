import type { Migration } from './types.js';

/**
 * Доменная схема: проекты, участники и их гранты, приглашения, колонки, типы,
 * версии, задачи (с сабтасками), документы и их связи.
 *
 * Составные внешние ключи у `tasks` физически запрещают ссылаться на колонку,
 * тип, версию или родительскую задачу из другого проекта.
 */
export const projectsTasks: Migration = {
  id: '002',
  name: 'projects, members, invitations, statuses, types, versions, tasks, documents',
  up(db): void {
    db.exec(`
      CREATE TABLE projects (
        id             TEXT PRIMARY KEY,
        name           TEXT NOT NULL,
        prefix         TEXT NOT NULL COLLATE NOCASE UNIQUE,
        logo_file      TEXT,
        logo_mime      TEXT,
        logo_updated_at INTEGER,
        task_counter   INTEGER NOT NULL DEFAULT 0,
        created_by     TEXT NOT NULL REFERENCES users(id),
        created_at     INTEGER NOT NULL,
        updated_at     INTEGER NOT NULL
      );

      CREATE TABLE invitations (
        id           TEXT PRIMARY KEY,
        project_id   TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        email        TEXT NOT NULL COLLATE NOCASE,
        role         TEXT NOT NULL CHECK (role IN ('admin','member','viewer')),
        token_hash   TEXT NOT NULL UNIQUE,
        invited_by   TEXT NOT NULL REFERENCES users(id),
        created_at   INTEGER NOT NULL,
        expires_at   INTEGER NOT NULL,
        accepted_at  INTEGER,
        accepted_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
        revoked_at   INTEGER
      );

      CREATE INDEX idx_invitations_project ON invitations(project_id, email);

      CREATE TABLE project_members (
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role       TEXT NOT NULL CHECK (role IN ('owner','admin','member','viewer')),
        created_at INTEGER NOT NULL,
        PRIMARY KEY (project_id, user_id)
      );

      CREATE INDEX idx_project_members_user ON project_members(user_id);

      CREATE UNIQUE INDEX uq_project_members_owner
        ON project_members(project_id) WHERE role = 'owner';

      CREATE TABLE project_member_permissions (
        project_id  TEXT NOT NULL,
        user_id     TEXT NOT NULL,
        capability  TEXT NOT NULL,
        granted_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
        granted_at  INTEGER NOT NULL,
        PRIMARY KEY (project_id, user_id, capability),
        FOREIGN KEY (project_id, user_id)
          REFERENCES project_members(project_id, user_id) ON DELETE CASCADE
      );

      CREATE INDEX idx_member_permissions_member
        ON project_member_permissions(project_id, user_id);

      CREATE TABLE task_statuses (
        id         TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name       TEXT NOT NULL COLLATE NOCASE,
        position   INTEGER NOT NULL,
        is_done    INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE (project_id, name),
        UNIQUE (id, project_id)
      );

      CREATE INDEX idx_statuses_project_position ON task_statuses(project_id, position);

      CREATE TABLE task_types (
        id         TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name       TEXT NOT NULL COLLATE NOCASE,
        color      TEXT NOT NULL,
        position   INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE (project_id, name),
        UNIQUE (id, project_id)
      );

      CREATE INDEX idx_types_project_position ON task_types(project_id, position);

      CREATE TABLE versions (
        id           TEXT PRIMARY KEY,
        project_id   TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name         TEXT NOT NULL COLLATE NOCASE,
        status       TEXT NOT NULL DEFAULT 'development'
                     CHECK (status IN ('development','released')),
        release_date TEXT,
        created_by   TEXT NOT NULL REFERENCES users(id),
        created_at   INTEGER NOT NULL,
        updated_at   INTEGER NOT NULL,
        UNIQUE (project_id, name),
        UNIQUE (id, project_id)
      );

      CREATE INDEX idx_versions_project ON versions(project_id);

      CREATE TABLE tasks (
        id              TEXT PRIMARY KEY,
        project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        number          INTEGER NOT NULL,
        title           TEXT NOT NULL,
        description_md  TEXT NOT NULL DEFAULT '',
        status_id       TEXT NOT NULL,
        type_id         TEXT NOT NULL,
        parent_task_id  TEXT,
        version_id      TEXT,
        assignee_id     TEXT REFERENCES users(id) ON DELETE SET NULL,
        created_by      TEXT NOT NULL REFERENCES users(id),
        position        INTEGER NOT NULL,
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL,
        UNIQUE (project_id, number),
        UNIQUE (id, project_id),
        FOREIGN KEY (status_id, project_id)
          REFERENCES task_statuses(id, project_id) ON DELETE NO ACTION,
        FOREIGN KEY (type_id, project_id)
          REFERENCES task_types(id, project_id) ON DELETE NO ACTION,
        FOREIGN KEY (version_id, project_id)
          REFERENCES versions(id, project_id) ON DELETE NO ACTION,
        FOREIGN KEY (parent_task_id, project_id)
          REFERENCES tasks(id, project_id) ON DELETE CASCADE
      );

      CREATE INDEX idx_tasks_column_position ON tasks(project_id, status_id, position);
      CREATE INDEX idx_tasks_parent ON tasks(parent_task_id);
      CREATE INDEX idx_tasks_version ON tasks(version_id);

      CREATE TABLE documents (
        id          TEXT PRIMARY KEY,
        project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        title       TEXT NOT NULL,
        content_md  TEXT NOT NULL DEFAULT '',
        version     INTEGER NOT NULL DEFAULT 1,
        created_by  TEXT NOT NULL REFERENCES users(id),
        updated_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
      );

      CREATE INDEX idx_documents_project_updated ON documents(project_id, updated_at);

      CREATE TABLE task_documents (
        task_id      TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        document_id  TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        attached_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
        attached_at  INTEGER NOT NULL,
        PRIMARY KEY (task_id, document_id)
      );

      CREATE INDEX idx_task_documents_document ON task_documents(document_id);
    `);
  },
};
