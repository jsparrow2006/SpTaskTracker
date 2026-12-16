import type { Capability, ProjectRole } from '@sptt/shared';
import { can } from '@sptt/shared';
import type { Db } from '../db/sqlite.js';
import { MemberRepository } from '../db/projects.js';
import { forbidden, notFound } from '../api/errors.js';

export interface ProjectAccess {
  projectId: string;
  userId: string;
  role: ProjectRole;
  /** Персональные гранты (роль `member`): `task.delete`, `doc.delete`. */
  grants: Capability[];
}

/**
 * Ядро доступа: роль пользователя в проекте + его гранты.
 *
 * `null` означает «не участник» — вызывающий код отдаёт 404, чтобы не
 * раскрывать существование проекта.
 */
export function getProjectAccess(
  db: Db,
  projectId: string,
  userId: string,
): ProjectAccess | null {
  const members = new MemberRepository(db);
  const role = members.findRole(projectId, userId);
  if (!role) return null;

  return {
    projectId,
    userId,
    role,
    grants: role === 'member' ? members.getGrants(projectId, userId) : [],
  };
}

/** Бросает 404/403 в зависимости от ситуации; не возвращает значение. */
export function requireProjectAccess(
  db: Db,
  projectId: string,
  userId: string,
): ProjectAccess {
  const access = getProjectAccess(db, projectId, userId);
  if (!access) throw notFound('Проект не найден или нет доступа');
  return access;
}

/** Проверить capability; бросает 403 при нехватке прав. */
export function requireCapability(access: ProjectAccess, capability: Capability): void {
  if (!can(access.role, capability, access.grants)) {
    throw forbidden('Недостаточно прав для этого действия');
  }
}
