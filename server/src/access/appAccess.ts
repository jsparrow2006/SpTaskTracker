import type { Repositories } from '../server/context.js';

/**
 * Права администрирования приложением: первый пользователь (bootstrap)
 * либо участник с ролью `admin`/`owner` хотя бы в одном проекте.
 *
 * Даёт доступ к общим настройкам (инвайты в приложение) и к созданию
 * проектов. MCP-токены сюда не входят — ими управляет каждый сам.
 */
export function canAdministerApp(repos: Repositories, userId: string): boolean {
  const first = repos.db
    .prepare('SELECT id FROM users ORDER BY created_at, rowid LIMIT 1')
    .get() as { id: string } | undefined;
  if (first?.id === userId) return true;
  const admin = repos.db
    .prepare(
      "SELECT 1 AS x FROM project_members WHERE user_id = ? AND role IN ('admin', 'owner') LIMIT 1",
    )
    .get(userId) as { x: number } | undefined;
  return admin !== undefined;
}
