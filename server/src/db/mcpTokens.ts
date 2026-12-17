import { randomUUID } from 'node:crypto';
import type { McpTokenDto } from '@sptt/shared';
import type { Db } from './sqlite.js';

export interface McpTokenRow {
  id: string;
  user_id: string;
  name: string;
  token_hash: string;
  /** Открытое значение токена для отображения; NULL у токенов до миграции 007. */
  token: string | null;
  created_at: number;
  last_used_at: number | null;
  revoked_at: number | null;
}

/**
 * MCP-токены агентов: токен действует от имени создавшего пользователя,
 * давая его права (включая гранты). Проверка — по SHA-256-хэшу; открытое
 * значение в колонке `token` нужно только для показа в настройках.
 */
export class McpTokenRepository {
  constructor(private readonly db: Db) {}

  create(params: { userId: string; name: string; tokenHash: string; token: string }): McpTokenRow {
    const row: McpTokenRow = {
      id: randomUUID(),
      user_id: params.userId,
      name: params.name,
      token_hash: params.tokenHash,
      token: params.token,
      created_at: Date.now(),
      last_used_at: null,
      revoked_at: null,
    };
    this.db
      .prepare(
        `INSERT INTO mcp_tokens (id, user_id, name, token_hash, token, created_at)
         VALUES (@id, @user_id, @name, @token_hash, @token, @created_at)`,
      )
      .run(row);
    return row;
  }

  /** Только действующие токены (не отозванные). */
  findByTokenHash(tokenHash: string): McpTokenRow | undefined {
    return this.db
      .prepare('SELECT * FROM mcp_tokens WHERE token_hash = ? AND revoked_at IS NULL')
      .get(tokenHash) as McpTokenRow | undefined;
  }

  listForUser(userId: string): McpTokenDto[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM mcp_tokens
          WHERE user_id = ? AND revoked_at IS NULL
          ORDER BY created_at DESC`,
      )
      .all(userId) as McpTokenRow[];
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      token: row.token,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at,
    }));
  }

  /** Отметить использование — для колонки «Использован». */
  touch(id: string): void {
    this.db.prepare('UPDATE mcp_tokens SET last_used_at = ? WHERE id = ?').run(Date.now(), id);
  }

  revoke(userId: string, id: string): boolean {
    return (
      this.db
        .prepare('UPDATE mcp_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL')
        .run(Date.now(), id, userId).changes > 0
    );
  }
}
