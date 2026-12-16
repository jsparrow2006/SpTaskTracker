import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ProjectFileDto } from '@sptt/shared';
import type { Repositories } from '../server/context.js';
import { requireProjectAccess, requireCapability } from '../access/projectAccess.js';
import { badRequest, notFound } from './errors.js';
import { saveProjectFile, readFileAttachment, fileHeaders, isImageMime } from '../uploads/fileStorage.js';
import type { FileRow } from '../db/files.js';

type AppRequest = FastifyRequest & { userId?: string };

function fileDto(projectId: string, row: FileRow & { attached: boolean }): ProjectFileDto {
  return {
    id: row.id,
    url: `/api/projects/${projectId}/files/${row.id}`,
    filename: row.filename,
    mime: row.mime,
    size: row.size,
    createdAt: row.created_at,
    uploadedBy: row.uploaded_by,
    attached: row.attached,
  };
}

/**
 * Загрузка и отдача вложений задач/документов (картинки и файлы для Markdown).
 *
 * Загрузка — multipart, поле `file`, опционально `?taskId=`/`?documentId=` для
 * немедленной привязки к блоку «Файлы»; права — `task.edit` (запись контента,
 * у `viewer` отсутствует). Список/открепление — по конкретной задаче или
 * документу. Отдача — любому участнику проекта: ссылки на файл вставляются
 * в Markdown и открываются `<img>`/переходом.
 */
export function registerFileRoutes(app: FastifyInstance, repos: Repositories): void {
  app.post('/api/projects/:projectId/files', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'task.edit');
    if (!request.isMultipart()) return badRequest('Ожидается multipart/form-data');

    const query = request.query as { taskId?: string; documentId?: string };
    if (query.taskId && !repos.tasks.findById(projectId, query.taskId)) throw notFound('Задача не найдена');
    if (query.documentId && !repos.documents.findById(projectId, query.documentId)) {
      throw notFound('Документ не найден');
    }

    const file = await request.file();
    if (!file) return badRequest('Файл не передан');

    let buffer: Buffer;
    try {
      buffer = await file.toBuffer();
    } catch {
      return reply.code(413).send({ error: 'Файл больше 10 МБ' });
    }

    const stored = saveProjectFile(projectId, file.filename, buffer);
    const row = repos.files.create({
      id: stored.id,
      project_id: projectId,
      filename: stored.filename,
      mime: stored.mime,
      size: stored.size,
      stored_name: stored.storedName,
      uploaded_by: userId,
      created_at: Date.now(),
    });

    // Немедленная привязка к блоку «Файлы» задачи или документа.
    if (query.taskId) repos.files.attachTask(query.taskId, row.id, userId);
    if (query.documentId) repos.files.attachDocument(query.documentId, row.id, userId);

    return reply.code(201).send({
      file: fileDto(projectId, { ...row, attached: Boolean(query.taskId || query.documentId) }),
    });
  });

  app.get('/api/projects/:projectId/files/:fileId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, fileId } = request.params as { projectId: string; fileId: string };
    requireProjectAccess(repos.db, projectId, userId);

    const row = repos.files.findById(projectId, fileId);
    if (!row) throw notFound('Файл не найден');
    const buffer = readFileAttachment(row.stored_name);
    if (!buffer) throw notFound('Файл отсутствует на диске');
    return reply.headers(fileHeaders(row.mime, row.filename, isImageMime(row.mime))).send(buffer);
  });

  app.get('/api/projects/:projectId/tasks/:taskId/files', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, taskId } = request.params as { projectId: string; taskId: string };
    requireProjectAccess(repos.db, projectId, userId);
    const task = repos.tasks.findById(projectId, taskId);
    if (!task) throw notFound('Задача не найдена');
    const files = repos.files.listForTask(projectId, taskId, task.description_md);
    return reply.send({ files: files.map((row) => fileDto(projectId, row)) });
  });

  app.delete(
    '/api/projects/:projectId/tasks/:taskId/files/:fileId',
    { preHandler: app.authenticate },
    async (request, reply) => {
      const userId = (request as AppRequest).userId!;
      const { projectId, taskId, fileId } = request.params as { projectId: string; taskId: string; fileId: string };
      const access = requireProjectAccess(repos.db, projectId, userId);
      requireCapability(access, 'task.edit');
      if (!repos.tasks.findById(projectId, taskId)) throw notFound('Задача не найдена');
      if (!repos.files.detachTask(taskId, fileId)) throw notFound('Файл не прикреплён к задаче');
      return reply.code(204).send();
    },
  );

  app.get(
    '/api/projects/:projectId/documents/:documentId/files',
    { preHandler: app.authenticate },
    async (request, reply) => {
      const userId = (request as AppRequest).userId!;
      const { projectId, documentId } = request.params as { projectId: string; documentId: string };
      requireProjectAccess(repos.db, projectId, userId);
      const document = repos.documents.findById(projectId, documentId);
      if (!document) throw notFound('Документ не найден');
      const files = repos.files.listForDocument(projectId, documentId, document.content_md);
      return reply.send({ files: files.map((row) => fileDto(projectId, row)) });
    },
  );

  app.delete(
    '/api/projects/:projectId/documents/:documentId/files/:fileId',
    { preHandler: app.authenticate },
    async (request, reply) => {
      const userId = (request as AppRequest).userId!;
      const { projectId, documentId, fileId } = request.params as {
        projectId: string;
        documentId: string;
        fileId: string;
      };
      const access = requireProjectAccess(repos.db, projectId, userId);
      requireCapability(access, 'doc.edit');
      if (!repos.documents.findById(projectId, documentId)) throw notFound('Документ не найден');
      if (!repos.files.detachDocument(documentId, fileId)) throw notFound('Файл не прикреплён к документу');
      return reply.code(204).send();
    },
  );
}
