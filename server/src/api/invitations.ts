import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createHash, randomBytes } from 'node:crypto';
import { config } from '../config/index.js';
import type { Repositories } from '../server/context.js';
import { hashPassword } from '../auth/password.js';
import { setSessionCookie } from '../auth/plugin.js';
import { badRequest, notFound, gone } from './errors.js';
import { registerSchema, validationPayload } from './schemas.js';
import { invitationStatus, type InvitationRow } from '../db/invitations.js';
import { toPublicUser } from '../db/users.js';
import { toProjectDto } from './serialize.js';

type AppRequest = FastifyRequest & { userId?: string };

function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${'*'.repeat(Math.max(0, local.length - visible.length))}@${domain}`;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function loadInvitation(repos: Repositories, token: string): InvitationRow {
  const row = repos.invitations.findByTokenHash(hashToken(token));
  if (!row) throw notFound('Приглашение не найдено');
  return row;
}

export function registerInvitationRoutes(app: FastifyInstance, repos: Repositories): void {
  const { invitations, projects, members, users, sessions } = repos;

  app.get('/api/invitations/:token', async (request, reply) => {
    const { token } = request.params as { token: string };
    const invitation = loadInvitation(repos, token);
    const project = projects.findById(invitation.project_id);
    const inviter = users.findById(invitation.invited_by);
    if (!project) throw notFound('Приглашение не найдено');
    const status = invitationStatus(invitation);
    if (status !== 'pending') {
      throw status === 'expired'
        ? gone('Срок действия приглашения истёк')
        : gone(status === 'revoked' ? 'Приглашение отозвано' : 'Приглашение уже принято');
    }

    return reply.send({
      invitation: {
        projectName: project.name,
        projectPrefix: project.prefix,
        role: invitation.role,
        email: maskEmail(invitation.email),
        invitedBy: inviter?.username ?? null,
        expiresAt: invitation.expires_at,
      },
    });
  });

  app.post('/api/invitations/:token/register', async (request, reply) => {
    const { token } = request.params as { token: string };
    const invitation = loadInvitation(repos, token);
    const project = projects.findById(invitation.project_id);
    if (!project) throw notFound('Приглашение не найдено');
    if (invitationStatus(invitation) !== 'pending') throw gone('Приглашение недоступно');

    const parsed = registerSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
    if (parsed.data.email !== invitation.email.toLowerCase()) {
      return reply.code(400).send({
        error: 'Email должен совпадать с приглашённым',
        fields: { email: `Ожидается адрес ${maskEmail(invitation.email)}` },
      });
    }

    if (users.findByEmail(parsed.data.email) || users.findByUsername(parsed.data.username)) {
      const fields: Record<string, string> = {};
      if (users.findByEmail(parsed.data.email)) fields.email = 'Этот email уже занят';
      if (users.findByUsername(parsed.data.username)) fields.username = 'Это имя пользователя уже занято';
      return reply.code(409).send({
        error: 'Пользователь с таким email или именем уже существует',
        ...Object.keys(fields).length > 0 ? { fields } : {},
      });
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const user = users.create({ email: parsed.data.email, username: parsed.data.username, passwordHash });
    const session = sessions.create(user.id, config.auth.sessionTtlMs);

    const run = repos.db.transaction(() => {
      members.add(invitation.project_id, user.id, invitation.role);
      invitations.markAccepted(invitation.id, user.id);
    });
    run();
    setSessionCookie(reply, session.token, session.expiresAt);

    return reply.code(201).send({ user: toPublicUser(user), project: toProjectDto({ ...project, task_count: 0, document_count: 0, member_count: 1 }) });
  });

  app.post('/api/invitations/:token/accept', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { token } = request.params as { token: string };
    const invitation = loadInvitation(repos, token);
    const project = projects.findById(invitation.project_id);
    if (!project) throw notFound('Приглашение не найдено');
    if (invitationStatus(invitation) !== 'pending') throw gone('Приглашение недоступно');

    const user = users.findById(userId);
    if (!user) throw notFound('Пользователь не найден');
    if (user.email.toLowerCase() !== invitation.email.toLowerCase()) {
      return badRequest('Войдите под email, на который отправлено приглашение');
    }
    if (members.isMember(invitation.project_id, user.id)) {
      invitations.markAccepted(invitation.id, user.id);
      return reply.send({ project: toProjectDto({ ...project, task_count: 0, document_count: 0, member_count: 1 }) });
    }

    members.add(invitation.project_id, user.id, invitation.role);
    invitations.markAccepted(invitation.id, user.id);
    return reply.send({ project: toProjectDto({ ...project, task_count: 0, document_count: 0, member_count: 1 }) });
  });
}

export const invitationTokenHash = hashToken;
export const randomInviteToken = (): string => randomBytes(32).toString('hex');
