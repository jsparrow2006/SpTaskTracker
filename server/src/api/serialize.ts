import type {
  Capability,
  DocumentDto,
  DocumentListItemDto,
  DocumentSectionDto,
  FilterPresetDto,
  MemberDto,
  ProjectDto,
  ProjectContextDto,
  StatusDto,
  TaskDto,
  TaskTypeDto,
  VersionDto,
} from '@sptt/shared';
import { formatDocKey, formatTaskKey } from '@sptt/shared';
import type { ProjectListItem, ProjectRow } from '../db/projects.js';
import type { StatusRow } from '../db/statuses.js';
import type { TypeRow } from '../db/taskTypes.js';
import type { VersionRow } from '../db/versions.js';
import type { TaskListItem, TaskRow } from '../db/tasks.js';
import type { DocumentListItem, DocumentRow } from '../db/documents.js';
import type { DocumentSectionListItem, DocumentSectionRow } from '../db/documentSections.js';
import type { FilterPresetRow } from '../db/filterPresets.js';
import { parseFilters } from '../db/filterPresets.js';
import type { MemberInfo } from '../db/projects.js';

export const toStatusDto = (row: StatusRow): StatusDto => ({
  id: row.id,
  name: row.name,
  position: row.position,
  isDone: row.is_done === 1,
});

export const toTypeDto = (row: TypeRow): TaskTypeDto => ({
  id: row.id,
  name: row.name,
  color: row.color,
  position: row.position,
});

export const toVersionDto = (row: VersionRow, taskCount = 0): VersionDto => ({
  id: row.id,
  name: row.name,
  status: row.status,
  releaseDate: row.release_date,
  taskCount,
});

export const toProjectDto = (row: ProjectRow | ProjectListItem): ProjectDto => ({
  id: row.id,
  name: row.name,
  prefix: row.prefix,
  docsPrefix: row.docs_prefix,
  logoUrl: row.logo_file ? `/api/projects/${row.id}/logo?v=${row.logo_updated_at ?? 0}` : null,
  taskCount: 'task_count' in row ? row.task_count : 0,
  documentCount: 'document_count' in row ? row.document_count : 0,
  memberCount: 'member_count' in row ? row.member_count : 0,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export const toMemberDto = (row: MemberInfo): MemberDto => ({
  userId: row.userId,
  username: row.username,
  email: row.email,
  role: row.role,
  grants: row.grants,
  createdAt: row.createdAt,
});

export function toProjectContext(
  row: ProjectRow,
  role: ProjectContextDto['role'],
  grants: Capability[],
  statuses: StatusRow[],
  types: TypeRow[],
  versions: VersionRow[],
  versionTaskCounts: Map<string, number>,
  members: MemberInfo[],
): ProjectContextDto {
  return {
    project: toProjectDto(row),
    role,
    grants,
    statuses: statuses.map(toStatusDto),
    types: types.map(toTypeDto),
    versions: versions.map((version) => toVersionDto(version, versionTaskCounts.get(version.id) ?? 0)),
    members: members.map(toMemberDto),
  };
}

export function toTaskDto(
  row: TaskRow | TaskListItem,
  prefix: string,
  assigneeUsername: string | null = null,
): TaskDto {
  const item = row as Partial<TaskListItem>;
  return {
    id: row.id,
    projectId: row.project_id,
    number: row.number,
    key: formatTaskKey(prefix, row.number),
    title: row.title,
    descriptionMd: row.description_md,
    statusId: row.status_id,
    typeId: row.type_id,
    parentId: row.parent_task_id,
    parentNumber: item.parent_number ?? null,
    parentTitle: item.parent_title ?? null,
    versionId: row.version_id,
    assigneeId: row.assignee_id,
    assigneeUsername,
    position: row.position,
    subtaskCount: item.subtask_count ?? 0,
    // Прогресс считается по статусам самих сабтасок (сколько из них в колонках
    // с is_done = 1), а не по статусу родителя.
    doneSubtaskCount: item.done_subtask_count ?? 0,
    documentCount: item.document_count ?? 0,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const toDocumentDto = (row: DocumentRow, docsPrefix: string): DocumentDto => ({
  id: row.id,
  projectId: row.project_id,
  number: row.number,
  key: formatDocKey(docsPrefix, row.number),
  sectionId: row.section_id,
  title: row.title,
  contentMd: row.content_md,
  version: row.version,
  createdBy: row.created_by,
  updatedBy: row.updated_by,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export const toDocumentListItemDto = (row: DocumentListItem, docsPrefix: string): DocumentListItemDto => ({
  id: row.id,
  projectId: row.project_id,
  number: row.number,
  key: formatDocKey(docsPrefix, row.number),
  sectionId: row.section_id,
  title: row.title,
  version: row.version,
  createdBy: row.created_by,
  updatedBy: row.updated_by,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export const toDocumentSectionDto = (row: DocumentSectionRow | DocumentSectionListItem): DocumentSectionDto => ({
  id: row.id,
  projectId: row.project_id,
  name: row.name,
  position: row.position,
  documentCount: 'document_count' in row ? row.document_count : 0,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/** Пресет фильтров; битый JSON в колонке → значения по умолчанию. */
export const toFilterPresetDto = (row: FilterPresetRow): FilterPresetDto => ({
  id: row.id,
  name: row.name,
  filters: parseFilters(row) ?? { query: '', statusId: '', assigneeId: '', versionId: '', sort: 'key' },
  updatedAt: row.updated_at,
});
