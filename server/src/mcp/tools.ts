import type { Repositories } from '../server/context.js';
import { formatDocKey } from '@sptt/shared';
import { requireProjectAccess, requireCapability } from '../access/projectAccess.js';
import { ApiError, badRequest, notFound } from '../api/errors.js';
import {
  commentCreateSchema,
  documentCreateSchema,
  documentPutSchema,
  taskCreateSchema,
  taskMoveSchema,
  taskPatchSchema,
  firstIssue,
} from '../api/schemas.js';
import { toDocumentDto, toDocumentListItemDto, toProjectDto, toTaskDto } from '../api/serialize.js';

/** Контекст вызова инструмента: репозитории и пользователь-владелец токена. */
export interface ToolContext {
  repos: Repositories;
  userId: string;
}

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (ctx: ToolContext, args: Record<string, unknown>) => Promise<unknown> | unknown;
}

const projectRef = {
  projectId: { type: 'string', description: 'ID проекта (см. list_projects)' },
};

const taskRef = {
  taskId: { type: 'string', description: 'ID задачи (см. list_tasks)' },
};

function parse<T>(schema: { safeParse: (value: unknown) => { success: boolean; data?: T; error?: { issues: unknown[] } } }, value: unknown): T {
  const result = schema.safeParse(value ?? {});
  if (!result.success || result.data === undefined) {
    // Ошибки валидации приходят с описанием первого нарушения.
    const message = result.error ? firstIssue(result.error as never) : 'Некорректные аргументы';
    throw badRequest(message);
  }
  return result.data;
}

/** DTO задачи с именем исполнителя и прогрессом сабтасок. */
function taskDto(repos: Repositories, projectId: string, taskId: string): unknown {
  const row = repos.tasks.findById(projectId, taskId);
  if (!row) return null;
  const prefix = repos.projects.findById(projectId)?.prefix ?? 'TASK';
  const list = repos.tasks.listForProject(projectId).find((item) => item.id === taskId);
  const assignee = row.assignee_id ? repos.users.findById(row.assignee_id) : undefined;
  return toTaskDto(list ?? row, prefix, assignee?.username ?? null);
}

function listTasks(repos: Repositories, projectId: string): unknown {
  const prefix = repos.projects.findById(projectId)?.prefix ?? 'TASK';
  const usernames = new Map(repos.members.list(projectId).map((m) => [m.userId, m.username]));
  return repos.tasks.listForProject(projectId).map((row) =>
    toTaskDto(row, prefix, row.assignee_id ? usernames.get(row.assignee_id) ?? null : null),
  );
}

/**
 * Инструменты MCP: управление задачами, документами и комментариями
 * от имени пользователя-владельца токена — с его правами (роль + гранты).
 */
export const MCP_TOOLS: McpTool[] = [
  {
    name: 'list_projects',
    description: 'Список проектов текущего пользователя с его ролью и счётчиками.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    handler: (ctx) => {
      const projects = ctx.repos.projects.listForUser(ctx.userId);
      return projects.map((row) => ({
        ...toProjectDto(row),
        role: ctx.repos.members.findRole(row.id, ctx.userId),
      }));
    },
  },

  {
    name: 'get_project',
    description:
      'Полный контекст проекта: колонки (статусы), типы задач, версии и участники. Нужен перед созданием задач — чтобы получить statusId/typeId/versionId/assigneeId.',
    inputSchema: {
      type: 'object',
      properties: projectRef,
      required: ['projectId'],
    },
    handler: (ctx, args) => {
      const { projectId } = args as { projectId: string };
      const access = requireProjectAccess(ctx.repos.db, projectId, ctx.userId);
      const { projects, statuses, types, versions, members } = ctx.repos;
      const project = projects.findById(projectId);
      if (!project) throw notFound('Проект не найден');
      return {
        project: toProjectDto({
          ...project,
          task_count: ctx.repos.tasks.listForProject(projectId).length,
          document_count: ctx.repos.documents.list(projectId).length,
          member_count: members.list(projectId).length,
        }),
        role: access.role,
        grants: access.grants,
        statuses: statuses.list(projectId),
        types: types.list(projectId),
        versions: versions.list(projectId),
        members: members.list(projectId).map((m) => ({
          userId: m.userId,
          username: m.username,
          role: m.role,
        })),
      };
    },
  },

  {
    name: 'list_tasks',
    description:
      'Задачи проекта (включая сабтаски). Фильтры опциональны: колонка, исполнитель, версия, подстрока по названию/ключу.',
    inputSchema: {
      type: 'object',
      properties: {
        ...projectRef,
        statusId: { type: 'string', description: 'Фильтр по колонке' },
        assigneeId: { type: 'string', description: 'Фильтр по исполнителю' },
        versionId: { type: 'string', description: 'Фильтр по версии' },
        query: { type: 'string', description: 'Подстрока по названию или ключу задачи' },
      },
      required: ['projectId'],
    },
    handler: (ctx, args) => {
      const { projectId, statusId, assigneeId, versionId, query } = args as {
        projectId: string;
        statusId?: string;
        assigneeId?: string;
        versionId?: string;
        query?: string;
      };
      requireProjectAccess(ctx.repos.db, projectId, ctx.userId);
      const q = (query ?? '').trim().toLowerCase();
      const all = listTasks(ctx.repos, projectId) as Array<Record<string, unknown>>;
      return all.filter((task) => {
        if (statusId && task.statusId !== statusId) return false;
        if (assigneeId && task.assigneeId !== assigneeId) return false;
        if (versionId && task.versionId !== versionId) return false;
        if (q && !String(task.title).toLowerCase().includes(q) && !String(task.key).toLowerCase().includes(q)) return false;
        return true;
      });
    },
  },

  {
    name: 'get_task',
    description: 'Задача с сабтасками, прикреплёнными документами и комментариями.',
    inputSchema: { type: 'object', properties: { ...projectRef, ...taskRef }, required: ['projectId', 'taskId'] },
    handler: (ctx, args) => {
      const { projectId, taskId } = args as { projectId: string; taskId: string };
      requireProjectAccess(ctx.repos.db, projectId, ctx.userId);
      const { tasks, documents, comments, users } = ctx.repos;
      const task = taskDto(ctx.repos, projectId, taskId);
      if (!task) throw notFound('Задача не найдена');
      const prefix = ctx.repos.projects.findById(projectId)?.prefix ?? 'TASK';
      return {
        task,
        subtasks: tasks.listSubtasks(taskId).map((row) =>
          toTaskDto(row, prefix, row.assignee_id ? users.findById(row.assignee_id)?.username ?? null : null),
        ),
        documents: documents.listForTask(taskId).map((row) => ({
          id: row.document_id,
          number: row.number,
          key: formatDocKey(ctx.repos.projects.findById(projectId)?.docs_prefix ?? 'DOC', row.number),
          title: row.title,
          version: row.version,
        })),
        comments: comments.listForTask(projectId, taskId).map((row) => ({
          id: row.id,
          authorUsername: row.author_username,
          bodyMd: row.body_md,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        })),
      };
    },
  },

  {
    name: 'create_task',
    description:
      'Создать задачу или сабтаску (parentId). Без statusId задача попадает в первую колонку, без typeId — в тип «Задача».',
    inputSchema: {
      type: 'object',
      properties: {
        ...projectRef,
        title: { type: 'string', description: 'Название (1–200 символов)' },
        descriptionMd: { type: 'string', description: 'Описание в Markdown' },
        statusId: { type: 'string', description: 'Колонка' },
        typeId: { type: 'string', description: 'Тип задачи' },
        versionId: { type: 'string', description: 'Версия' },
        assigneeId: { type: 'string', description: 'Исполнитель — участник проекта' },
        parentId: { type: 'string', description: 'Родительская задача (сабтаска)' },
      },
      required: ['projectId', 'title'],
    },
    handler: (ctx, args) => {
      const { projectId, ...rest } = args as { projectId: string };
      const access = requireProjectAccess(ctx.repos.db, projectId, ctx.userId);
      requireCapability(access, 'task.create');
      const data = parse(taskCreateSchema, rest);
      try {
        const task = ctx.repos.tasks.create({ ...data, projectId, createdBy: ctx.userId });
        return taskDto(ctx.repos, projectId, task.id);
      } catch (error) {
        if (error instanceof Error) throw badRequest(error.message);
        throw error;
      }
    },
  },

  {
    name: 'update_task',
    description: 'Обновить поля задачи: название, описание, колонка, тип, версия, исполнитель.',
    inputSchema: {
      type: 'object',
      properties: {
        ...projectRef,
        ...taskRef,
        title: { type: 'string' },
        descriptionMd: { type: 'string' },
        statusId: { type: 'string' },
        typeId: { type: 'string' },
        versionId: { type: 'string', description: 'ID версии или null, чтобы снять' },
        assigneeId: { type: 'string', description: 'ID исполнителя или null, чтобы снять' },
      },
      required: ['projectId', 'taskId'],
    },
    handler: (ctx, args) => {
      const { projectId, taskId, ...rest } = args as { projectId: string; taskId: string };
      const access = requireProjectAccess(ctx.repos.db, projectId, ctx.userId);
      requireCapability(access, 'task.edit');
      const data = parse(taskPatchSchema, rest);
      try {
        const task = ctx.repos.tasks.update(projectId, taskId, data);
        if (!task) throw notFound('Задача не найдена');
        return taskDto(ctx.repos, projectId, taskId);
      } catch (error) {
        if (error instanceof ApiError) throw error;
        if (error instanceof Error) throw badRequest(error.message);
        throw error;
      }
    },
  },

  {
    name: 'move_task',
    description: 'Перенести задачу в колонку (и на позицию в ней). Индекс по умолчанию — конец колонки.',
    inputSchema: {
      type: 'object',
      properties: {
        ...projectRef,
        ...taskRef,
        statusId: { type: 'string', description: 'Целевая колонка' },
        index: { type: 'integer', description: 'Позиция в колонке (0 — начало)', minimum: 0 },
      },
      required: ['projectId', 'taskId', 'statusId'],
    },
    handler: (ctx, args) => {
      const { projectId, taskId, statusId, index } = args as {
        projectId: string;
        taskId: string;
        statusId: string;
        index?: number;
      };
      const access = requireProjectAccess(ctx.repos.db, projectId, ctx.userId);
      requireCapability(access, 'task.move');
      const target = index ?? ctx.repos.tasks.listForProject(projectId).filter((t) => t.status_id === statusId).length;
      const parsed = parse(taskMoveSchema, { statusId, index: target });
      const task = ctx.repos.tasks.move(projectId, taskId, parsed);
      if (!task) throw notFound('Задача не найдена');
      return taskDto(ctx.repos, projectId, taskId);
    },
  },

  {
    name: 'delete_task',
    description: 'Удалить задачу (для участника с ролью member требуется грант task.delete).',
    inputSchema: { type: 'object', properties: { ...projectRef, ...taskRef }, required: ['projectId', 'taskId'] },
    handler: (ctx, args) => {
      const { projectId, taskId } = args as { projectId: string; taskId: string };
      const access = requireProjectAccess(ctx.repos.db, projectId, ctx.userId);
      requireCapability(access, 'task.delete');
      if (!ctx.repos.tasks.delete(projectId, taskId)) throw notFound('Задача не найдена');
      return { ok: true };
    },
  },

  {
    name: 'list_documents',
    description: 'Документы проекта (заголовки, версии).',
    inputSchema: { type: 'object', properties: projectRef, required: ['projectId'] },
    handler: (ctx, args) => {
      const { projectId } = args as { projectId: string };
      requireProjectAccess(ctx.repos.db, projectId, ctx.userId);
      const docsPrefix = ctx.repos.projects.findById(projectId)?.docs_prefix ?? 'DOC';
      return ctx.repos.documents.list(projectId).map((row) => toDocumentListItemDto(row, docsPrefix));
    },
  },

  {
    name: 'get_document',
    description: 'Документ целиком, включая содержимое Markdown.',
    inputSchema: {
      type: 'object',
      properties: { ...projectRef, documentId: { type: 'string', description: 'ID документа' } },
      required: ['projectId', 'documentId'],
    },
    handler: (ctx, args) => {
      const { projectId, documentId } = args as { projectId: string; documentId: string };
      requireProjectAccess(ctx.repos.db, projectId, ctx.userId);
      const doc = ctx.repos.documents.findById(projectId, documentId);
      if (!doc) throw notFound('Документ не найден');
      return toDocumentDto(doc, ctx.repos.projects.findById(projectId)?.docs_prefix ?? 'DOC');
    },
  },

  {
    name: 'create_document',
    description: 'Создать документ проекта.',
    inputSchema: {
      type: 'object',
      properties: {
        ...projectRef,
        title: { type: 'string' },
        contentMd: { type: 'string', description: 'Содержимое в Markdown' },
      },
      required: ['projectId', 'title'],
    },
    handler: (ctx, args) => {
      const { projectId, ...rest } = args as { projectId: string };
      const access = requireProjectAccess(ctx.repos.db, projectId, ctx.userId);
      requireCapability(access, 'doc.create');
      const data = parse(documentCreateSchema, rest);
      const doc = ctx.repos.documents.create(projectId, { ...data, createdBy: ctx.userId });
      return toDocumentDto(doc, ctx.repos.projects.findById(projectId)?.docs_prefix ?? 'DOC');
    },
  },

  {
    name: 'update_document',
    description:
      'Обновить документ. expectedVersion — текущая версия (оптимистическая блокировка); без него берётся текущая.',
    inputSchema: {
      type: 'object',
      properties: {
        ...projectRef,
        documentId: { type: 'string', description: 'ID документа' },
        title: { type: 'string' },
        contentMd: { type: 'string' },
        expectedVersion: { type: 'integer', minimum: 1, description: 'Версия для проверки конфликта' },
      },
      required: ['projectId', 'documentId'],
    },
    handler: (ctx, args) => {
      const { projectId, documentId, expectedVersion, ...rest } = args as {
        projectId: string;
        documentId: string;
        expectedVersion?: number;
        title?: string;
        contentMd?: string;
      };
      const access = requireProjectAccess(ctx.repos.db, projectId, ctx.userId);
      requireCapability(access, 'doc.edit');
      const current = ctx.repos.documents.findById(projectId, documentId);
      if (!current) throw notFound('Документ не найден');
      const data = parse(documentPutSchema, {
        title: rest.title ?? current.title,
        contentMd: rest.contentMd ?? current.content_md,
        version: expectedVersion ?? current.version,
      });
      try {
        const doc = ctx.repos.documents.update(projectId, documentId, {
          title: data.title,
          contentMd: data.contentMd,
          expectedVersion: data.version,
          updatedBy: ctx.userId,
        });
        return toDocumentDto(doc ?? current, ctx.repos.projects.findById(projectId)?.docs_prefix ?? 'DOC');
      } catch (error) {
        if (error instanceof Error && error.name === 'VersionConflictError') {
          throw badRequest('Конфликт версий: документ изменён другим пользователем');
        }
        throw error;
      }
    },
  },

  {
    name: 'list_comments',
    description: 'Комментарии задачи.',
    inputSchema: { type: 'object', properties: { ...projectRef, ...taskRef }, required: ['projectId', 'taskId'] },
    handler: (ctx, args) => {
      const { projectId, taskId } = args as { projectId: string; taskId: string };
      requireProjectAccess(ctx.repos.db, projectId, ctx.userId);
      return ctx.repos.comments.listForTask(projectId, taskId).map((row) => ({
        id: row.id,
        authorUsername: row.author_username,
        bodyMd: row.body_md,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
    },
  },

  {
    name: 'add_comment',
    description: 'Добавить комментарий к задаче (Markdown).',
    inputSchema: {
      type: 'object',
      properties: { ...projectRef, ...taskRef, bodyMd: { type: 'string', description: 'Текст в Markdown' } },
      required: ['projectId', 'taskId', 'bodyMd'],
    },
    handler: (ctx, args) => {
      const { projectId, taskId, ...rest } = args as { projectId: string; taskId: string };
      const access = requireProjectAccess(ctx.repos.db, projectId, ctx.userId);
      requireCapability(access, 'task.edit');
      const data = parse(commentCreateSchema, rest);
      const row = ctx.repos.comments.create(projectId, { taskId, authorId: ctx.userId, bodyMd: data.bodyMd });
      return { id: row.id, bodyMd: row.body_md, createdAt: row.created_at };
    },
  },
];
