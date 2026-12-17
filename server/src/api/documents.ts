import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Repositories } from '../server/context.js';
import { requireProjectAccess, requireCapability } from '../access/projectAccess.js';
import { badRequest, notFound, conflict, ApiError } from './errors.js';
import {
  documentCreateSchema,
  documentPutSchema,
  documentSectionCreateSchema,
  documentSectionPatchSchema,
  validationPayload,
} from './schemas.js';
import { toDocumentDto, toDocumentListItemDto, toDocumentSectionDto } from './serialize.js';

type AppRequest = FastifyRequest & { userId?: string };

/** Префикс ключей документации проекта (дефолт — как в миграции). */
const docsPrefixOf = (repos: Repositories, projectId: string): string =>
  repos.projects.findById(projectId)?.docs_prefix ?? 'DOC';

export function registerDocumentRoutes(app: FastifyInstance, repos: Repositories): void {
  const { documents, documentSections } = repos;

  app.get('/api/projects/:projectId/documents', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    requireProjectAccess(repos.db, projectId, userId);
    const docsPrefix = docsPrefixOf(repos, projectId);
    return reply.send({ documents: documents.list(projectId).map((row) => toDocumentListItemDto(row, docsPrefix)) });
  });

  app.post('/api/projects/:projectId/documents', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'doc.create');

    const parsed = documentCreateSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));

    try {
      const document = documents.create(projectId, { ...parsed.data, createdBy: userId });
      return reply.code(201).send({ document: toDocumentDto(document, docsPrefixOf(repos, projectId)) });
    } catch (error) {
      if (error instanceof Error && error.message) return badRequest(error.message);
      throw error;
    }
  });

  app.get('/api/projects/:projectId/documents/:docId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, docId } = request.params as { projectId: string; docId: string };
    requireProjectAccess(repos.db, projectId, userId);
    const document = documents.findById(projectId, docId);
    if (!document) throw notFound('Документ не найден');
    return reply.send({ document: toDocumentDto(document, docsPrefixOf(repos, projectId)) });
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
        sectionId: parsed.data.sectionId,
        expectedVersion: parsed.data.version,
        updatedBy: userId,
      });
      if (!document) throw notFound('Документ не найден');
      return reply.send({ document: toDocumentDto(document, docsPrefixOf(repos, projectId)) });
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

  // --- Разделы документации -------------------------------------------------

  app.get('/api/projects/:projectId/document-sections', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    requireProjectAccess(repos.db, projectId, userId);
    return reply.send({ sections: documentSections.list(projectId).map(toDocumentSectionDto) });
  });

  app.post('/api/projects/:projectId/document-sections', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'doc.create');

    const parsed = documentSectionCreateSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
    if (documentSections.findByName(projectId, parsed.data.name)) {
      return conflict('Раздел с таким названием уже существует');
    }

    const section = documentSections.create(projectId, parsed.data);
    return reply.code(201).send({ section: toDocumentSectionDto(section) });
  });

  app.patch(
    '/api/projects/:projectId/document-sections/:sectionId',
    { preHandler: app.authenticate },
    async (request, reply) => {
      const userId = (request as AppRequest).userId!;
      const { projectId, sectionId } = request.params as { projectId: string; sectionId: string };
      const access = requireProjectAccess(repos.db, projectId, userId);
      requireCapability(access, 'doc.edit');

      const parsed = documentSectionPatchSchema.safeParse(request.body ?? {});
      if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
      const name = parsed.data.name;
      if (!name) return badRequest('Нет полей для обновления');
      const existing = documentSections.findByName(projectId, name);
      if (existing && existing.id !== sectionId) return conflict('Раздел с таким названием уже существует');

      const section = documentSections.update(projectId, sectionId, { name });
      if (!section) throw notFound('Раздел не найден');
      return reply.send({ section: toDocumentSectionDto(section) });
    },
  );

  app.delete(
    '/api/projects/:projectId/document-sections/:sectionId',
    { preHandler: app.authenticate },
    async (request, reply) => {
      const userId = (request as AppRequest).userId!;
      const { projectId, sectionId } = request.params as { projectId: string; sectionId: string };
      const access = requireProjectAccess(repos.db, projectId, userId);
      requireCapability(access, 'doc.edit');
      if (!documentSections.delete(projectId, sectionId)) throw notFound('Раздел не найден');
      return reply.send({ ok: true });
    },
  );
}
