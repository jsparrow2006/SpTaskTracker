import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repositories } from '../server/context.js';
import { requireProjectAccess, requireCapability } from '../access/projectAccess.js';
import { badRequest, notFound, conflict } from './errors.js';
import {
  statusCreateSchema,
  statusPatchSchema,
  reorderSchema,
  typeCreateSchema,
  typePatchSchema,
  versionCreateSchema,
  versionPatchSchema,
  validationPayload,
} from './schemas.js';
import { toStatusDto, toTypeDto, toVersionDto } from './serialize.js';

type AppRequest = FastifyRequest & { userId?: string };

export function registerBoardRoutes(app: FastifyInstance, repos: Repositories): void {
  const { statuses, types, versions } = repos;

  app.post('/api/projects/:projectId/statuses', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'status.manage');

    const parsed = statusCreateSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
    try {
      return reply.code(201).send({ status: toStatusDto(statuses.create(projectId, parsed.data)) });
    } catch (error) {
      if (String(error).includes('UNIQUE')) return conflict('Колонка с таким названием уже существует');
      throw error;
    }
  });

  app.patch('/api/projects/:projectId/statuses/:statusId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, statusId } = request.params as { projectId: string; statusId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'status.manage');

    const parsed = statusPatchSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));

    const current = statuses.findById(projectId, statusId);
    if (!current) throw notFound('Колонка не найдена');
    if (parsed.data.isDone === false && current.is_done === 1) {
      const doneCount = statuses.list(projectId).filter((row) => row.is_done === 1).length;
      if (doneCount <= 1) return conflict('Нужна хотя бы одна финальная колонка');
    }

    try {
      const updated = statuses.update(projectId, statusId, parsed.data);
      if (!updated) throw notFound('Колонка не найдена');
      return reply.send({ status: toStatusDto(updated) });
    } catch (error) {
      if (String(error).includes('UNIQUE')) return conflict('Колонка с таким названием уже существует');
      throw error;
    }
  });

  app.post('/api/projects/:projectId/statuses/reorder', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'status.manage');

    const parsed = reorderSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
    const existing = statuses.list(projectId);
    const existingIds = new Set(existing.map((row) => row.id));
    if (parsed.data.ids.length !== existing.length || parsed.data.ids.some((id) => !existingIds.has(id))) {
      return badRequest('Порядок должен содержать все колонки проекта');
    }

    statuses.reorder(projectId, parsed.data.ids);
    return reply.send({ statuses: statuses.list(projectId).map(toStatusDto) });
  });

  app.delete('/api/projects/:projectId/statuses/:statusId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, statusId } = request.params as { projectId: string; statusId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'status.manage');

    const query = (request.query ?? {}) as { moveTo?: string };
    const current = statuses.findById(projectId, statusId);
    if (!current) throw notFound('Колонка не найдена');
    const taskCount = repos.db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE project_id = ? AND status_id = ?').get(projectId, statusId) as { n: number };
    if (taskCount.n > 0 && !query.moveTo) return badRequest('Укажите колонку-назначение для задач');

    if (!statuses.delete(projectId, statusId, query.moveTo)) {
      return conflict('Нельзя удалить эту колонку');
    }
    return reply.send({ ok: true });
  });

  app.post('/api/projects/:projectId/types', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'type.manage');

    const parsed = typeCreateSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
    try {
      return reply.code(201).send({ type: toTypeDto(types.create(projectId, parsed.data)) });
    } catch (error) {
      if (String(error).includes('UNIQUE')) return conflict('Тип с таким названием уже существует');
      throw error;
    }
  });

  app.patch('/api/projects/:projectId/types/:typeId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, typeId } = request.params as { projectId: string; typeId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'type.manage');

    const parsed = typePatchSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
    try {
      const updated = types.update(projectId, typeId, parsed.data);
      if (!updated) throw notFound('Тип не найден');
      return reply.send({ type: toTypeDto(updated) });
    } catch (error) {
      if (String(error).includes('UNIQUE')) return conflict('Тип с таким названием уже существует');
      throw error;
    }
  });

  app.post('/api/projects/:projectId/types/reorder', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'type.manage');

    const parsed = reorderSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
    const existing = types.list(projectId);
    const existingIds = new Set(existing.map((row) => row.id));
    if (parsed.data.ids.length !== existing.length || parsed.data.ids.some((id) => !existingIds.has(id))) {
      return badRequest('Порядок должен содержать все типы проекта');
    }

    types.reorder(projectId, parsed.data.ids);
    return reply.send({ types: types.list(projectId).map(toTypeDto) });
  });

  app.delete('/api/projects/:projectId/types/:typeId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, typeId } = request.params as { projectId: string; typeId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'type.manage');

    const query = (request.query ?? {}) as { reassignTo?: string };
    const taskCount = repos.db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE project_id = ? AND type_id = ?').get(projectId, typeId) as { n: number };
    if (taskCount.n > 0 && !query.reassignTo) return badRequest('Укажите тип-заменитель для задач');

    if (!types.delete(projectId, typeId, query.reassignTo)) return conflict('Нельзя удалить этот тип');
    return reply.send({ ok: true });
  });

  app.post('/api/projects/:projectId/versions', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'version.manage');

    const parsed = versionCreateSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
    try {
      return reply.code(201).send({ version: toVersionDto(versions.create(projectId, { ...parsed.data, createdBy: userId })) });
    } catch (error) {
      if (String(error).includes('UNIQUE')) return conflict('Версия с таким названием уже существует');
      throw error;
    }
  });

  app.patch('/api/projects/:projectId/versions/:versionId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, versionId } = request.params as { projectId: string; versionId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'version.manage');

    const parsed = versionPatchSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
    try {
      const updated = versions.update(projectId, versionId, parsed.data);
      if (!updated) throw notFound('Версия не найдена');
      return reply.send({ version: toVersionDto(updated, versions.countTasks(projectId, versionId)) });
    } catch (error) {
      if (String(error).includes('UNIQUE')) return conflict('Версия с таким названием уже существует');
      throw error;
    }
  });

  app.delete('/api/projects/:projectId/versions/:versionId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, versionId } = request.params as { projectId: string; versionId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'version.manage');
    if (!versions.delete(projectId, versionId)) throw notFound('Версия не найдена');
    return reply.send({ ok: true });
  });
}
