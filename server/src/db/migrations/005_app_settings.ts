import type { Migration } from './types.js';

/**
 * Общие настройки приложения:
 *
 * - `app_invitations` — приглашения на регистрацию аккаунта без привязки
 *   к проекту (раздел «Настройки приложения»); в отличие от `invitations`
 *   здесь нет `project_id`/`role`;
 * - `mcp_tokens` — токены MCP для агентов: действуют от имени создавшего
 *   пользователя и дают его права. Хранится только SHA-256-хэш токена.
 */
export const appSettings: Migration = {
  id: '005',
  name: 'app_invitations, mcp_tokens',
  up(db): void {
    db.exec(`
      CREATE TABLE app_invitations (
        id           TEXT PRIMARY KEY,
        email        TEXT NOT NULL,
        token_hash   TEXT NOT NULL UNIQUE,
        invited_by   TEXT NOT NULL REFERENCES users(id),
        created_at   INTEGER NOT NULL,
        expires_at   INTEGER NOT NULL,
        accepted_at  INTEGER,
        accepted_by  TEXT REFERENCES users(id),
        revoked_at   INTEGER
      );

      CREATE INDEX idx_app_invitations_email ON app_invitations(email);

      CREATE TABLE mcp_tokens (
        id            TEXT PRIMARY KEY,
        user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name          TEXT NOT NULL,
        token_hash    TEXT NOT NULL UNIQUE,
        created_at    INTEGER NOT NULL,
        last_used_at  INTEGER,
        revoked_at    INTEGER
      );

      CREATE INDEX idx_mcp_tokens_user ON mcp_tokens(user_id);
    `);
  },
};
