import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repositories } from '../server/context.js';
import { requireProjectAccess } from '../access/projectAccess.js';
import { conflict, notFound } from './errors.js';
import { filterPresetCreateSchema, filterPresetPatchSchema, validationPayload } from './schemas.js';
import { toFilterPresetDto } from './serialize.js';

type AppRequest = FastifyRequest & { userId?: string };

/**
 * Пресеты фильтров задач: личные наборы фильтров доски/списка на пользователя.
 * Доступ — участник проекта (любая роль, включая `viewer`): пресеты не влияют
 * на данные проекта, только на вид пользователя.
 */
export function registerFilterPresetRoutes(app: FastifyInstance, repos: Repositories): void {
  const { filterPresets } = repos;

  app.get('/api/projects/:projectId/filter-presets', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    requireProjectAccess(repos.db, projectId, userId);

    return reply.send({ presets: filterPresets.list(userId, projectId).map(toFilterPresetDto) });
  });

  app.post('/api/projects/:projectId/filter-presets', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    requireProjectAccess(repos.db, projectId, userId);

    const parsed = filterPresetCreateSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
    try {
      const row = filterPresets.create(userId, projectId, parsed.data);
      return reply.code(201).send({ preset: toFilterPresetDto(row) });
    } catch (error) {
      if (String(error).includes('UNIQUE')) return conflict('Пресет с таким названием уже существует');
      throw error;
    }
  });

  app.patch('/api/projects/:projectId/filter-presets/:presetId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, presetId } = request.params as { projectId: string; presetId: string };
    requireProjectAccess(repos.db, projectId, userId);

    const parsed = filterPresetPatchSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
    if (!filterPresets.findById(userId, projectId, presetId)) throw notFound('Пресет не найден');

    try {
      const updated = filterPresets.update(userId, projectId, presetId, parsed.data);
      if (!updated) throw notFound('Пресет не найден');
      return reply.send({ preset: toFilterPresetDto(updated) });
    } catch (error) {
      if (String(error).includes('UNIQUE')) return conflict('Пресет с таким названием уже существует');
      throw error;
    }
  });

  app.delete('/api/projects/:projectId/filter-presets/:presetId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, presetId } = request.params as { projectId: string; presetId: string };
    requireProjectAccess(repos.db, projectId, userId);

    if (!filterPresets.delete(userId, projectId, presetId)) throw notFound('Пресет не найден');
    return reply.send({ ok: true });
  });
}
