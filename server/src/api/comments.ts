import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repositories } from '../server/context.js';
import { requireProjectAccess, requireCapability } from '../access/projectAccess.js';
import { forbidden, notFound } from './errors.js';import { commentCreateSchema, commentPatchSchema, validationPayload } from './schemas.js';
import type { CommentWithAuthor } from '../db/comments.js';

type AppRequest = FastifyRequest & { userId?: string };

interface CommentDto {
  id: string;
  taskId: string;
  authorId: string;
  authorUsername: string;
  bodyMd: string;
  createdAt: number;
  updatedAt: number;
}

function commentDto(row: CommentWithAuthor): CommentDto {
  return {
    id: row.id,
    taskId: row.task_id,
    authorId: row.author_id,
    authorUsername: row.author_username,
    bodyMd: row.body_md,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Комментарии к задаче.
 *
 * Чтение — любому участнику проекта (включая `viewer`); создание и правка —
 * через `task.edit` (у `viewer` его нет); удаление и правка чужого
 * комментария — только `owner`/`admin`.
 */
export function registerCommentRoutes(app: FastifyInstance, repos: Repositories): void {
  const { comments, tasks } = repos;

  app.get('/api/projects/:projectId/tasks/:taskId/comments', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, taskId } = request.params as { projectId: string; taskId: string };
    requireProjectAccess(repos.db, projectId, userId);
    if (!tasks.findById(projectId, taskId)) throw notFound('Задача не найдена');
    return reply.send({ comments: comments.listForTask(projectId, taskId).map(commentDto) });
  });

  app.post('/api/projects/:projectId/tasks/:taskId/comments', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, taskId } = request.params as { projectId: string; taskId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'task.edit');
    if (!tasks.findById(projectId, taskId)) throw notFound('Задача не найдена');

    const parsed = commentCreateSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));

    const row = comments.create(projectId, { taskId, authorId: userId, bodyMd: parsed.data.bodyMd });
    const withAuthor = comments.listForTask(projectId, taskId).find((item) => item.id === row.id)!;
    return reply.code(201).send({ comment: commentDto(withAuthor) });
  });

  app.patch('/api/projects/:projectId/tasks/:taskId/comments/:commentId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, taskId, commentId } = request.params as { projectId: string; taskId: string; commentId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'task.edit');

    const existing = comments.findById(projectId, commentId);
    if (!existing || existing.task_id !== taskId) throw notFound('Комментарий не найден');
    const isModerator = access.role === 'owner' || access.role === 'admin';
    if (existing.author_id !== userId && !isModerator) throw forbidden('Можно править только свои комментарии');

    const parsed = commentPatchSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));

    comments.updateBody(projectId, commentId, parsed.data.bodyMd);
    const updated = comments.listForTask(projectId, taskId).find((item) => item.id === commentId)!;
    return reply.send({ comment: commentDto(updated) });
  });

  app.delete('/api/projects/:projectId/tasks/:taskId/comments/:commentId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, taskId, commentId } = request.params as { projectId: string; taskId: string; commentId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'task.edit');

    const existing = comments.findById(projectId, commentId);
    if (!existing || existing.task_id !== taskId) throw notFound('Комментарий не найден');
    const isModerator = access.role === 'owner' || access.role === 'admin';
    if (existing.author_id !== userId && !isModerator) throw forbidden('Можно удалять только свои комментарии');

    comments.delete(projectId, commentId);
    return reply.code(204).send();
  });
}
