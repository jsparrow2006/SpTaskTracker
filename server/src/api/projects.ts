import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Capability, ProjectRole } from '@sptt/shared';
import { canAssignRole, canRemoveMember, isCapability } from '@sptt/shared';
import { config } from '../config/index.js';
import type { Repositories } from '../server/context.js';
import { requireProjectAccess, requireCapability, type ProjectAccess } from '../access/projectAccess.js';
import { canAdministerApp } from '../access/appAccess.js';
import { conflict, badRequest, forbidden, notFound, ApiError } from './errors.js';
import {
  projectCreateSchema,
  projectPatchSchema,
  memberAddSchema,
  memberRoleSchema,
  permissionsSchema,
  validationPayload,
} from './schemas.js';
import { toProjectContext, toProjectDto } from './serialize.js';
import { invitationStatus } from '../db/invitations.js';
import { toPublicUser } from '../db/users.js';
import { deleteLogoFile, logoHeaders, readLogo, readProjectLogo, saveLogo } from '../uploads/logoStorage.js';

type AppRequest = FastifyRequest & { userId?: string };

export function registerProjectRoutes(app: FastifyInstance, repos: Repositories): void {
  const { projects, members, statuses, types, versions, users, invitations } = repos;

  app.get('/api/projects', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    return reply.send({ projects: projects.listForUser(userId).map(toProjectDto) });
  });

  app.post('/api/projects', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    // Создавать проекты — как и управлять общими настройками: первый
    // пользователь или админ/владелец хотя бы одного проекта.
    if (!canAdministerApp(repos, userId)) throw forbidden('Недостаточно прав для создания проектов');
    const parsed = projectCreateSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));

    if (projects.findByPrefix(parsed.data.prefix)) {
      return reply.code(409).send({ error: 'Проект с таким префиксом уже существует' });
    }

    try {
      const project = projects.create({ ...parsed.data, createdBy: userId });
      return reply.code(201).send({ project: toProjectDto({ ...project, task_count: 0, document_count: 0, member_count: 1 }) });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (String(error).includes('UNIQUE')) {
        return reply.code(409).send({ error: 'Проект с таким префиксом уже существует' });
      }
      throw error;
    }
  });

  app.get('/api/projects/:projectId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    const project = projects.findById(projectId);
    if (!project) throw notFound('Проект не найден');

    const counts = new Map<string, number>();
    for (const version of versions.list(projectId)) counts.set(version.id, versions.countTasks(projectId, version.id));

    return reply.send({
      project: toProjectContext(
        project,
        access.role,
        access.grants,
        statuses.list(projectId),
        types.list(projectId),
        versions.list(projectId),
        counts,
        members.list(projectId),
      ),
    });
  });

  app.patch('/api/projects/:projectId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'project.settings');

    const parsed = projectPatchSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
    if (parsed.data.prefix && projects.findByPrefix(parsed.data.prefix)?.id !== projectId) {
      return conflict('Проект с таким префиксом уже существует');
    }

    const project = projects.update(projectId, parsed.data);
    if (!project) throw notFound('Проект не найден');
    return reply.send({ project: toProjectDto({ ...project, task_count: 0, document_count: 0, member_count: 0 }) });
  });

  app.get('/api/projects/:projectId/logo', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    requireProjectAccess(repos.db, projectId, userId);
    const logo = readProjectLogo(repos.db, projectId);
    if (!logo) throw notFound('Логотип не найден');
    const buffer = readLogo(logo.file);
    if (!buffer) throw notFound('Файл логотипа отсутствует');
    return reply.headers(logoHeaders(logo.mime)).send(buffer);
  });

  app.put('/api/projects/:projectId/logo', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'project.settings');
    if (!request.isMultipart()) return badRequest('Ожидается multipart/form-data');

    const file = await request.file();
    if (!file) return badRequest('Файл не передан');
    let buffer: Buffer;
    try {
      buffer = await file.toBuffer();
    } catch {
      return reply.code(413).send({ error: 'Логотип больше 2 МБ' });
    }

    const stored = saveLogo(projectId, buffer);
    const previous = repos.projects.findById(projectId)?.logo_file ?? null;
    repos.db
      .prepare('UPDATE projects SET logo_file = ?, logo_mime = ?, logo_updated_at = ?, updated_at = ? WHERE id = ?')
      .run(stored.file, stored.mime, Date.now(), Date.now(), projectId);
    deleteLogoFile(previous);
    return reply.send({ logoUrl: `/api/projects/${projectId}/logo?v=${Date.now()}` });
  });

  app.delete('/api/projects/:projectId/logo', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'project.settings');
    const previous = repos.projects.findById(projectId)?.logo_file ?? null;
    if (!previous) throw notFound('Логотип не найден');
    repos.db.prepare('UPDATE projects SET logo_file = NULL, logo_mime = NULL, logo_updated_at = NULL, updated_at = ? WHERE id = ?').run(Date.now(), projectId);
    deleteLogoFile(previous);
    return reply.send({ ok: true });
  });

  app.delete('/api/projects/:projectId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'project.delete');
    projects.delete(projectId);
    return reply.send({ ok: true });
  });

  app.get('/api/projects/:projectId/invitations', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'invitation.manage');
    return reply.send({ invitations: invitations.listForProject(projectId) });
  });

  app.post('/api/projects/:projectId/invitations', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'invitation.manage');

    const parsed = (await import('./schemas.js')).invitationCreateSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
    if (!canAssignRole(access.role, parsed.data.role)) return badRequest('Недопустимая роль приглашения');
    if (invitations.hasActiveForEmail(projectId, parsed.data.email)) return conflict('Активное приглашение уже существует');

    const existing = users.findByEmail(parsed.data.email);
    if (existing && members.isMember(projectId, existing.id)) return conflict('Пользователь уже является участником проекта');

    const { createHash, randomBytes } = await import('node:crypto');
    const token = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const expiresAt = Date.now() + 7 * 86_400_000;
    invitations.create({ projectId, email: parsed.data.email, role: parsed.data.role, tokenHash, invitedBy: userId, expiresAt });
    return reply.code(201).send({ inviteUrl: `/invite/${token}`, email: parsed.data.email, role: parsed.data.role, expiresAt });
  });

  app.delete('/api/projects/:projectId/invitations/:invitationId', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId, invitationId } = request.params as { projectId: string; invitationId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'invitation.manage');
    if (!invitations.revoke(projectId, invitationId)) throw notFound('Приглашение не найдено');
    return reply.send({ ok: true });
  });

  app.post('/api/projects/:projectId/members', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    const access = requireProjectAccess(repos.db, projectId, userId);
    requireCapability(access, 'member.manage');

    const parsed = memberAddSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
    if (!canAssignRole(access.role, parsed.data.role)) return badRequest('Недопустимая роль участника');

    const candidate = users.findByEmail(parsed.data.login) ?? users.findByUsername(parsed.data.login);
    if (!candidate) throw notFound('Пользователь не найден');
    if (members.isMember(projectId, candidate.id)) return conflict('Пользователь уже является участником проекта');

    members.add(projectId, candidate.id, parsed.data.role);
    return reply.code(201).send({ member: members.list(projectId).find((item) => item.userId === candidate.id) });
  });

  app.patch('/api/projects/:projectId/members/:userId', { preHandler: app.authenticate }, async (request, reply) => {
    const actorId = (request as AppRequest).userId!;
    const { projectId, userId: targetId } = request.params as { projectId: string; userId: string };
    const access = requireProjectAccess(repos.db, projectId, actorId);
    requireCapability(access, 'member.manage');

    const parsed = memberRoleSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
    const current = members.findRole(projectId, targetId);
    if (!current) throw notFound('Участник не найден');
    if (!canAssignRole(access.role, current) || !canAssignRole(access.role, parsed.data.role)) {
      return badRequest('Недопустимая смена роли');
    }

    if (current === 'owner' || parsed.data.role === 'owner') {
      return badRequest('Роль владельца меняется только через передачу владения');
    }

    members.updateRole(projectId, targetId, parsed.data.role);
    if (parsed.data.role !== 'member') {
      // Гранты действуют только для member; при выходе из роли чистим записи.
      members.setGrants(projectId, targetId, [], actorId);
    }
    return reply.send({ member: members.list(projectId).find((item) => item.userId === targetId) });
  });

  app.put('/api/projects/:projectId/members/:userId/permissions', { preHandler: app.authenticate }, async (request, reply) => {
    const actorId = (request as AppRequest).userId!;
    const { projectId, userId: targetId } = request.params as { projectId: string; userId: string };
    const access = requireProjectAccess(repos.db, projectId, actorId);
    requireCapability(access, 'member.manage');

    const parsed = permissionsSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
    if (members.findRole(projectId, targetId) !== 'member') return badRequest('Гранты доступны только для роли member');

    const capabilities = parsed.data.capabilities.filter(isCapability);
    if (capabilities.length !== parsed.data.capabilities.length) return badRequest('Неизвестная capability');
    members.setGrants(projectId, targetId, capabilities as Capability[], actorId);
    return reply.send({ member: members.list(projectId).find((item) => item.userId === targetId) });
  });

  app.delete('/api/projects/:projectId/members/:userId', { preHandler: app.authenticate }, async (request, reply) => {
    const actorId = (request as AppRequest).userId!;
    const { projectId, userId: targetId } = request.params as { projectId: string; userId: string };
    const access = requireProjectAccess(repos.db, projectId, actorId);
    requireCapability(access, 'member.manage');

    const current = members.findRole(projectId, targetId);
    if (!current) throw notFound('Участник не найден');
    if (targetId === actorId) {
      if (current === 'owner') return badRequest('Владелец не может выйти из проекта');
      // Self-leave is allowed for non-owner members and viewers.
    } else if (!canRemoveMember(access.role, current)) {
      return badRequest('Недопустимое удаление участника');
    }

    members.remove(projectId, targetId);
    return reply.send({ ok: true });
  });

  app.post('/api/projects/:projectId/transfer-owner', { preHandler: app.authenticate }, async (request, reply) => {
    const actorId = (request as AppRequest).userId!;
    const { projectId } = request.params as { projectId: string };
    const access = requireProjectAccess(repos.db, projectId, actorId);
    requireCapability(access, 'project.settings');
    if (access.role !== 'owner') throw badRequest('Передача владения доступна только владельцу');

    const body = (request.body ?? {}) as { userId?: unknown };
    const targetId = typeof body.userId === 'string' ? body.userId : '';
    if (!targetId || !members.transferOwner(projectId, actorId, targetId)) {
      return badRequest('Не удалось передать владение');
    }
    return reply.send({ members: members.list(projectId) });
  });
}

export const invitationStatusFor = invitationStatus;
export const publicUser = toPublicUser;
