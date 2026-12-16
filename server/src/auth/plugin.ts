import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config/index.js';
import type { SessionRepository, UserRepository } from '../db/users.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Устанавливается `authenticate` для защищённых маршрутов. */
    userId?: string;
  }
  interface FastifyInstance {
    /** `preHandler`, отклоняющий запросы без валидной cookie сессии. */
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

export interface AuthDeps {
  users: UserRepository;
  sessions: SessionRepository;
}

/**
 * Добавляет поиск сессии как `preHandler` и делает хелперы cookie доступными
 * auth-маршрутам.
 */
export function registerAuth(app: FastifyInstance, deps: AuthDeps): void {
  app.decorate('authenticate', async (request: FastifyRequest, reply: FastifyReply) => {
    const token = request.cookies[config.auth.cookieName];
    const session = token ? deps.sessions.findByToken(token) : undefined;

    if (!session) {
      await reply.code(401).send({ error: 'Требуется авторизация' });
      return;
    }
    request.userId = session.user_id;
  });
}

export function setSessionCookie(reply: FastifyReply, token: string, expiresAt: number): void {
  reply.setCookie(config.auth.cookieName, token, {
    httpOnly: true,
    // Lax сохраняет cookie при обычной навигации и блокирует кросс-сайтовые POST.
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires: new Date(expiresAt),
  });
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(config.auth.cookieName, { path: '/' });
}
