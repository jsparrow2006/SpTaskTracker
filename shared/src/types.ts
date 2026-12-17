import type { Capability, ProjectRole } from './permissions.js';

/** Публичный DTO текущего пользователя (без hash пароля). */
export interface AuthUser {
  id: string;
  email: string;
  username: string;
  createdAt: number;
}

export interface ProjectDto {
  id: string;
  name: string;
  prefix: string;
  /** Префикс ключей документации (`DOC-3`); см. `formatDocKey`. */
  docsPrefix: string;
  logoUrl: string | null;
  taskCount: number;
  documentCount: number;
  memberCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface StatusDto {
  id: string;
  name: string;
  position: number;
  isDone: boolean;
}

export interface TaskTypeDto {
  id: string;
  name: string;
  color: string;
  position: number;
}

export type VersionStatus = 'development' | 'released';

export interface VersionDto {
  id: string;
  name: string;
  status: VersionStatus;
  releaseDate: string | null;
  taskCount: number;
}

export interface MemberDto {
  userId: string;
  username: string;
  email: string;
  role: ProjectRole;
  grants: Capability[];
  createdAt: number;
}

export interface ProjectContextDto {
  project: ProjectDto;
  role: ProjectRole;
  grants: Capability[];
  statuses: StatusDto[];
  types: TaskTypeDto[];
  versions: VersionDto[];
  members: MemberDto[];
}

export interface TaskDto {
  id: string;
  projectId: string;
  number: number;
  key: string;
  title: string;
  descriptionMd: string;
  statusId: string;
  typeId: string;
  parentId: string | null;
  parentNumber: number | null;
  parentTitle: string | null;
  versionId: string | null;
  assigneeId: string | null;
  assigneeUsername: string | null;
  position: number;
  subtaskCount: number;
  doneSubtaskCount: number;
  documentCount: number;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface DocumentDto {
  id: string;
  projectId: string;
  /** Порядковый номер документации в проекте (выдаётся при создании). */
  number: number;
  /** Отображаемый ключ `{docsPrefix}-{number}`. */
  key: string;
  /** Раздел документации; `null` — без раздела. */
  sectionId: string | null;
  title: string;
  contentMd: string;
  version: number;
  createdBy: string;
  updatedBy: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface DocumentListItemDto {
  id: string;
  projectId: string;
  number: number;
  key: string;
  sectionId: string | null;
  title: string;
  version: number;
  createdBy: string;
  updatedBy: string | null;
  createdAt: number;
  updatedAt: number;
}

/** Раздел документации: группирует статьи на странице «Документы». */
export interface DocumentSectionDto {
  id: string;
  projectId: string;
  name: string;
  position: number;
  documentCount: number;
  createdAt: number;
  updatedAt: number;
}

export type AppInvitationStatus = 'pending' | 'accepted' | 'revoked' | 'expired';

/** Приглашение в приложение (регистрация аккаунта без привязки к проекту). */
export interface AppInvitationDto {
  id: string;
  email: string;
  status: AppInvitationStatus;
  createdAt: number;
  expiresAt: number;
  invitedBy: string;
  invitedByUsername: string;
}

/** MCP-токен агента: действует от имени создавшего пользователя. */
export interface McpTokenDto {
  id: string;
  name: string;
  /** Открытое значение для показа в настройках; NULL у токенов до миграции 007. */
  token: string | null;
  createdAt: number;
  lastUsedAt: number | null;
}

/** Файл-вложение проекта: привязан к задаче/документу или упомянут в их Markdown. */
export interface ProjectFileDto {
  id: string;
  url: string;
  filename: string;
  mime: string;
  size: number;
  createdAt: number;
  uploadedBy: string;
  /** true — файл явно прикреплён через блок «Файлы» (можно открепить). */
  attached: boolean;
}

/**
 * Значения фильтров задач (доска/список). Поля со ссылками (`statusId`,
 * `assigneeId`, `versionId`) содержат ID конкретного проекта; `''` — «все»,
 * `'none'` — «без значения» для исполнителя/версии.
 */
export interface TaskFilterValues {
  query: string;
  statusId: string;
  assigneeId: string;
  versionId: string;
  sort: 'key' | 'title' | 'updated';
}

/** Сохранённый пользователем пресет фильтров задач проекта. */
export interface FilterPresetDto {
  id: string;
  name: string;
  filters: TaskFilterValues;
  updatedAt: number;
}
