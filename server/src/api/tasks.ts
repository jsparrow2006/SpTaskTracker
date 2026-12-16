import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { TaskDto } from '@sptt/shared';
import type { Repositories } from '../server/context.js';
import { requireProjectAccess, requireCapability } from '../access/projectAccess.js';
import { badRequest, notFound } from './errors.js';
import {
  taskCreateSchema,
  taskPatchSchema,
  taskMoveSchema,
  attachDocumentSchema,
  validationPayload,
} from './schemas.js';
import { toTaskDto } from './serialize.js';

type AppRequest = FastifyRequest & { userId?: string };

function taskDto(
  repos: Repositories,
  projectId: string,
  taskId: string,
): TaskDto | undefined {
  const row = repos.tasks.findById(projectId, taskId);
  if (!row) return undefined;
  const prefix = repos.projects.findById(projectId)?.prefix ?? 'TASK';
  const list = repos.tasks.listForProject(projectId).find((item) => item.id === taskId);
  const assignee = row.assignee_id ? repos.users.findById(row.assignee_id) : undefined;
  const doneStatusIds = new Set(repos.statuses.list(projectId).filter((status) => status.is_done === 1).map((status) => status.id));
  return toTaskDto(list ?? row, prefix, assignee?.username ?? null, { doneStatusIds });
}

export function registerTaskRoutes(app: FastifyInstance, repos: Repositories): void {
  const { tasks, documents, projects } = repos;

  app.get('/api/projects/:projectId/tasks', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    requireProjectAccess(repos.db, projectId, userId);

    const prefix = projects.findById(projectId)?.prefix ?? 'TASK';
    const doneStatusIds = new Set(repos.statuses.list(projectId).filter((status) => status.is_done === 1).map((status) => status.id));
    const usernames = new Map(repos.members.list(projectId).map((member) => [member.userId, member.username]));
    const rows = tasks.listForProject(projectId);
    return reply.send({
      tasks: rows.map((row) =>
        toTaskDto(row, prefix, row.assignee_id ? usernames.get(row.assignee_id) ?? null : null, { doneStatusIds }),
      ),
    });
  });

  app.post('/api/projects/:projectId/tasks', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'task.create');

    const parsed = taskCreateSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));

    try {
      const task = tasks.create({ ...parsed.data, projectId, createdBy: userId });
      const dto = taskDto(repos, projectId, task.id);
      return reply.code(201).send({ task: dto });
    } catch (error) {
      if (error instanceof Error && error.message) return badRequest(error.message);
      throw error;
    }
  });

  app.get('/api/projects/:projectId/tasks/:taskId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, taskId } = request.params as { projectId: string; taskId: string };
    requireProjectAccess(repos.db, projectId, userId);

    const task = taskDto(repos, projectId, taskId);
    if (!task) throw notFound('Задача не найдена');
    const subtasks = tasks.listSubtasks(taskId).map((row) =>
      toTaskDto(row, projects.findById(projectId)?.prefix ?? 'TASK', row.assignee_id ? repos.users.findById(row.assignee_id)?.username ?? null : null),
    );
    const docs = documents.listForTask(taskId).map((row) => ({ id: row.document_id, title: row.title, version: row.version, attachedAt: row.attached_at }));
    return reply.send({ task, subtasks, documents: docs });
  });

  app.patch('/api/projects/:projectId/tasks/:taskId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, taskId } = request.params as { projectId: string; taskId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'task.edit');

    const parsed = taskPatchSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));

    try {
      const task = tasks.update(projectId, taskId, parsed.data);
      if (!task) throw notFound('Задача не найдена');
      return reply.send({ task: taskDto(repos, projectId, taskId) });
    } catch (error) {
      if (error instanceof Error && error.message) return badRequest(error.message);
      throw error;
    }
  });

  app.post('/api/projects/:projectId/tasks/:taskId/move', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, taskId } = request.params as { projectId: string; taskId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'task.move');

    const parsed = taskMoveSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));

    const task = tasks.move(projectId, taskId, parsed.data);
    if (!task) throw notFound('Задача не найдена');
    const prefix = projects.findById(projectId)?.prefix ?? 'TASK';
    const doneStatusIds = new Set(repos.statuses.list(projectId).filter((status) => status.is_done === 1).map((status) => status.id));
    return reply.send({
      task: taskDto(repos, projectId, taskId),
      tasks: tasks.listForProject(projectId).map((row) => toTaskDto(row, prefix, null, { doneStatusIds })),
    });
  });

  app.delete('/api/projects/:projectId/tasks/:taskId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, taskId } = request.params as { projectId: string; taskId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'task.delete');

    if (!tasks.delete(projectId, taskId)) throw notFound('Задача не найдена');
    return reply.send({ ok: true });
  });

  app.post('/api/projects/:projectId/tasks/:taskId/documents', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, taskId } = request.params as { projectId: string; taskId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'doc.attach');

    const parsed = attachDocumentSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
    if (!documents.attach(projectId, taskId, parsed.data.documentId, userId)) {
      return badRequest('Задача или документ не найдены');
    }
    return reply.code(201).send({ documents: documents.listForTask(taskId).map((row) => ({ id: row.document_id, title: row.title, version: row.version, attachedAt: row.attached_at })) });
  });

  app.delete('/api/projects/:projectId/tasks/:taskId/documents/:documentId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, taskId, documentId } = request.params as { projectId: string; taskId: string; documentId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'doc.attach');

    if (!documents.detach(projectId, taskId, documentId)) throw notFound('Связь не найдена');
    return reply.send({ ok: true });
  });
}
