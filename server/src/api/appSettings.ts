import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { AppInvitationDto, McpTokenDto } from '@sptt/shared';
import type { Repositories } from '../server/context.js';
import { config } from '../config/index.js';
import { hashPassword } from '../auth/password.js';
import { setSessionCookie } from '../auth/plugin.js';
import { badRequest, conflict, forbidden, notFound } from './errors.js';
import { validationPayload } from './schemas.js';

type AppRequest = FastifyRequest & { userId?: string };

const appInvitationCreateSchema = z.object({
  email: z.string().trim().email('Укажите корректный email').max(200),
});

const mcpTokenCreateSchema = z.object({
  name: z.string().trim().min(1, 'Укажите имя токена').max(100),
});

const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');
const randomInviteToken = (): string => randomBytes(32).toString('hex');
const randomMcpToken = (): string => `mcp_${randomBytes(32).toString('hex')}`;

/**
 * Общие настройки приложения:
 *
 * - инвайты на регистрацию аккаунта (без привязки к проекту) — создаёт
 *   первый пользователь (bootstrap) или участник с ролью `admin`/`owner`
 *   хотя бы в одном проекте;
 * - MCP-токены агентов — любой авторизованный управляет только своими.
 */
export function registerAppSettingsRoutes(app: FastifyInstance, repos: Repositories): void {
  const { users, appInvitations, mcpTokens, db } = repos;

  /** Первый пользователь (bootstrap) или админ/владелец хотя бы одного проекта. */
  const canManageInvites = (userId: string): boolean => {
    const first = db.prepare('SELECT id FROM users ORDER BY created_at, rowid LIMIT 1').get() as
      | { id: string }
      | undefined;
    if (first?.id === userId) return true;
    const admin = db
      .prepare("SELECT 1 AS x FROM project_members WHERE user_id = ? AND role IN ('admin', 'owner') LIMIT 1")
      .get(userId) as { x: number } | undefined;
    return admin !== undefined;
  };

  app.get('/api/settings', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    return reply.send({ canManageInvites: canManageInvites(userId) });
  });

  // --- Инвайты в приложение ---------------------------------------------

  app.get('/api/settings/invitations', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    if (!canManageInvites(userId)) throw forbidden('Недостаточно прав для управления приглашениями');
    return reply.send({ invitations: appInvitations.listAll() });
  });

  app.post('/api/settings/invitations', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    if (!canManageInvites(userId)) throw forbidden('Недостаточно прав для управления приглашениями');

    const parsed = appInvitationCreateSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
    const email = parsed.data.email.toLowerCase();

    if (users.findByEmail(email)) throw conflict('Пользователь с таким email уже существует');
    if (appInvitations.hasActiveForEmail(email)) throw conflict('Активное приглашение уже существует');

    const token = randomInviteToken();
    const row = appInvitations.create({ email, tokenHash: hashToken(token), invitedBy: userId });
    const invitation: AppInvitationDto = {
      id: row.id,
      email: row.email,
      status: 'pending',
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      invitedBy: row.invited_by,
      invitedByUsername: users.findById(userId)?.username ?? '',
    };

    // Ссылка возвращается один раз — дальше показывается только статус.
    return reply.code(201).send({ inviteUrl: `/invite/${token}`, invitation });
  });

  app.delete('/api/settings/invitations/:id', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    if (!canManageInvites(userId)) throw forbidden('Недостаточно прав для управления приглашениями');
    const { id } = request.params as { id: string };
    if (!appInvitations.revoke(id)) throw notFound('Приглашение не найдено');
    return reply.send({ ok: true });
  });

  // --- MCP-токены агентов ------------------------------------------------

  app.get('/api/settings/mcp-tokens', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    return reply.send({ tokens: mcpTokens.listForUser(userId) });
  });

  app.post('/api/settings/mcp-tokens', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const parsed = mcpTokenCreateSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));

    const token = randomMcpToken();
    const row = mcpTokens.create({ userId, name: parsed.data.name, tokenHash: hashToken(token) });
    const dto: McpTokenDto = {
      id: row.id,
      name: row.name,
      createdAt: row.created_at,
      lastUsedAt: null,
    };
    // Значение токена показывается один раз — в БД остаётся только хэш.
    return reply.code(201).send({ token, tokenInfo: dto });
  });

  app.delete('/api/settings/mcp-tokens/:id', { preHandler: app.authenticate }, async (request, reply) => {
    const userId = (request as AppRequest).userId!;
    const { id } = request.params as { id: string };
    if (!mcpTokens.revoke(userId, id)) throw notFound('Токен не найден');
    return reply.send({ ok: true });
  });

  // --- Публичная часть: приглашение в приложение -------------------------

  app.get('/api/app-invitations/:token', async (request, reply) => {
    const { token } = request.params as { token: string };
    const row = appInvitations.findByTokenHash(hashToken(token));
    if (!row) throw notFound('Приглашение не найдено');
    return reply.send({
      invitation: {
        kind: 'app' as const,
        email: row.email,
        invitedBy: users.findById(row.invited_by)?.username ?? null,
        expiresAt: row.expires_at,
      },
    });
  });

  app.post('/api/app-invitations/:token/register', async (request, reply) => {
    const { token } = request.params as { token: string };
    const row = appInvitations.findByTokenHash(hashToken(token));
    if (!row) throw notFound('Приглашение не найдено');
    if (row.accepted_at !== null || row.revoked_at !== null || row.expires_at <= Date.now()) {
      throw badRequest('Приглашение недоступно');
    }

    const parsed = z
      .object({
        email: z.string().trim().email(),
        username: z.string().trim().min(3).max(24).regex(/^[A-Za-z0-9._-]+$/, 'Недопустимые символы в имени'),
        password: z.string().min(8).max(128),
      })
      .safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send(validationPayload(parsed.error));
    if (parsed.data.email.toLowerCase() !== row.email.toLowerCase()) {
      return reply.code(400).send({
        error: 'Email должен совпадать с приглашённым',
        fields: { email: 'Используйте email из приглашения' },
      });
    }
    if (users.findByEmail(parsed.data.email) || users.findByUsername(parsed.data.username)) {
      const fields: Record<string, string> = {};
      if (users.findByEmail(parsed.data.email)) fields.email = 'Этот email уже занят';
      if (users.findByUsername(parsed.data.username)) fields.username = 'Это имя пользователя уже занято';
      return reply.code(409).send({ error: 'Пользователь с таким email или именем уже существует', fields });
    }

    // Хэширование пароля и сессия — общие с auth-роутами (scrypt + cookie).
    const passwordHash = await hashPassword(parsed.data.password);
    const user = users.create({
      email: parsed.data.email,
      username: parsed.data.username,
      passwordHash,
    });
    appInvitations.markAccepted(row.id, user.id);
    const session = repos.sessions.create(user.id, config.auth.sessionTtlMs);
    setSessionCookie(reply, session.token, session.expiresAt);

    return reply.code(201).send({
      user: { id: user.id, email: user.email, username: user.username, createdAt: user.created_at },
    });
  });
}
