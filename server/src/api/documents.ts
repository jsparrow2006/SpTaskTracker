import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repositories } from '../server/context.js';
import { requireProjectAccess, requireCapability } from '../access/projectAccess.js';
import { badRequest, notFound, conflict, ApiError } from './errors.js';
import { documentCreateSchema, documentPutSchema, validationPayload } from './schemas.js';
import { toDocumentDto, toDocumentListItemDto } from './serialize.js';

type AppRequest = FastifyRequest & { userId?: string };

export function registerDocumentRoutes(app: FastifyInstance, repos: Repositories): void {
  const { documents } = repos;

  app.get('/api/projects/:projectId/documents', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    requireProjectAccess(repos.db, projectId, userId);
    return reply.send({ documents: documents.list(projectId).map(toDocumentListItemDto) });
  });

  app.post('/api/projects/:projectId/documents', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'doc.create');

    const parsed = documentCreateSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
    const document = documents.create(projectId, { ...parsed.data, createdBy: userId });
    return reply.code(201).send({ document: toDocumentDto(document) });
  });

  app.get('/api/projects/:projectId/documents/:docId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, docId } = request.params as { projectId: string; docId: string };
    requireProjectAccess(repos.db, projectId, userId);
    const document = documents.findById(projectId, docId);
    if (!document) throw notFound('Документ не найден');
    return reply.send({ document: toDocumentDto(document) });
  });

  app.put('/api/projects/:projectId/documents/:docId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, docId } = request.params as { projectId: string; docId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'doc.edit');

    const parsed = documentPutSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));

    try {
      const document = documents.update(projectId, docId, {
        title: parsed.data.title,
        contentMd: parsed.data.contentMd,
        expectedVersion: parsed.data.version,
        updatedBy: userId,
      });
      if (!document) throw notFound('Документ не найден');
      return reply.send({ document: toDocumentDto(document) });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (error instanceof Error && error.name === 'VersionConflictError') {
        return conflict(error.message, 'version_conflict');
      }
      if (error instanceof Error && error.message) return badRequest(error.message);
      throw error;
    }
  });

  app.delete('/api/projects/:projectId/documents/:docId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, docId } = request.params as { projectId: string; docId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'doc.delete');
    if (!documents.delete(projectId, docId)) throw notFound('Документ не найден');
    return reply.send({ ok: true });
  });
}
