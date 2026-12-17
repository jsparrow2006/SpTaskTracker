import type { Migration } from './types.js';

/**
 * Значение MCP-токена в открытом виде: колонка `token`.
 *
 * Раньше в БД хранился только SHA-256-хэш, и токен показывался один раз при
 * создании. Чтобы значение отображалось всегда (список токенов + копирование),
 * сохраняем его рядом с хэшем; хэш по-прежнему используется для проверки
 * `Authorization: Bearer`. Старые токены получают `NULL` — их значение
 * необратимо и не восстановить (такие токены показываются без значения).
 */
export const mcpTokenValue: Migration = {
  id: '007',
  name: 'mcp_tokens.token',
  up(db): void {
    db.exec('ALTER TABLE mcp_tokens ADD COLUMN token TEXT');
  },
};
