/**
 * Ролевая модель проекта и capability-проверки.
 *
 * Роли: `owner`, `admin`, `member`, `viewer`. `owner`/`admin` всегда имеют все
 * capability, `viewer` — только чтение (на API capability-проверки не проходят
 * ни для одного изменяющего действия). `member` имеет базовый набор capability
 * по умолчанию; два capability требуют явной выдачи на конкретного участника:
 * `task.delete` и `doc.delete`.
 */

export type ProjectRole = 'owner' | 'admin' | 'member' | 'viewer';

export type Capability =
  | 'task.create'
  | 'task.edit'
  | 'task.move'
  | 'task.delete'
  | 'doc.create'
  | 'doc.edit'
  | 'doc.delete'
  | 'doc.attach'
  | 'project.settings'
  | 'project.delete'
  | 'member.manage'
  | 'invitation.manage'
  | 'status.manage'
  | 'type.manage'
  | 'version.manage';

/** Все capability без `project.delete` (владелец) — для `admin`. */
const ADMIN_CAPABILITIES: readonly Capability[] = [
  'task.create',
  'task.edit',
  'task.move',
  'task.delete',
  'doc.create',
  'doc.edit',
  'doc.delete',
  'doc.attach',
  'project.settings',
  'member.manage',
  'invitation.manage',
  'status.manage',
  'type.manage',
  'version.manage',
];

const OWNER_CAPABILITIES: readonly Capability[] = [...ADMIN_CAPABILITIES, 'project.delete'];

/** Capability, которые `member` имеет по умолчанию (без грантов). */
export const MEMBER_DEFAULT_CAPABILITIES: readonly Capability[] = [
  'task.create',
  'task.edit',
  'task.move',
  'doc.create',
  'doc.edit',
  'doc.attach',
];

/** Capability, которые `member` получает только по явной выдаче. */
export const GRANTABLE_MEMBER_CAPABILITIES: readonly Capability[] = ['task.delete', 'doc.delete'];

export const ROLE_PERMISSIONS: Readonly<Record<ProjectRole, readonly Capability[]>> = {
  owner: OWNER_CAPABILITIES,
  admin: ADMIN_CAPABILITIES,
  member: MEMBER_DEFAULT_CAPABILITIES,
  viewer: [],
};

/** Полный набор capability, допустимый в грантах участника. */
export const ALL_CAPABILITIES: readonly Capability[] = [
  ...new Set([...OWNER_CAPABILITIES, ...GRANTABLE_MEMBER_CAPABILITIES]),
];

export const PROJECT_ROLES: readonly ProjectRole[] = ['owner', 'admin', 'member', 'viewer'];

export function isProjectRole(value: unknown): value is ProjectRole {
  return typeof value === 'string' && (PROJECT_ROLES as readonly string[]).includes(value);
}

export function isCapability(value: unknown): value is Capability {
  return typeof value === 'string' && (ALL_CAPABILITIES as readonly string[]).includes(value);
}

/**
 * Проверка capability.
 *
 * `granted` — персональные гранты участника (роль `member`); действуют только
 * для `GRANTABLE_MEMBER_CAPABILITIES`. Для `owner`/`admin`/`viewer` гранты
 * игнорируются.
 */
export function can(
  role: ProjectRole,
  capability: Capability,
  granted: readonly Capability[] = [],
): boolean {
  switch (role) {
    case 'owner':
      return OWNER_CAPABILITIES.includes(capability);
    case 'admin':
      return ADMIN_CAPABILITIES.includes(capability);
    case 'viewer':
      return false;
    case 'member':
      if (MEMBER_DEFAULT_CAPABILITIES.includes(capability)) return true;
      return (
        GRANTABLE_MEMBER_CAPABILITIES.includes(capability) && granted.includes(capability)
      );
  }
}

/**
 * Может ли `actor` выдать/сменить роль `target` (текущая роль участника).
 *
 * Владелец управляет всеми, кроме самого владельца; администратор — только
 * `member`/`viewer`. Роль `owner` выдаётся только через передачу владения.
 */
export function canAssignRole(actor: ProjectRole, target: ProjectRole): boolean {
  if (actor === 'owner') return target !== 'owner';
  if (actor === 'admin') return target === 'member' || target === 'viewer';
  return false;
}

/** Может ли `actor` удалить участника с ролью `target`. */
export function canRemoveMember(actor: ProjectRole, target: ProjectRole): boolean {
  return canAssignRole(actor, target);
}
