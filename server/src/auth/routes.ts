import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config/index.js';
import { hashPassword, verifyPassword } from './password.js';
import { clearSessionCookie, setSessionCookie, type AuthDeps } from './plugin.js';
import { toPublicUser } from '../db/users.js';
import { validationPayload } from '../api/schemas.js';

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Некорректный email'),
  password: z.string().min(1, 'Введите пароль').max(config.auth.passwordMaxLength),
});

const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email('Некорректный email'),
  username: z
    .string()
    .trim()
    .min(3, 'Имя пользователя: минимум 3 символа')
    .max(24, 'Имя пользователя: максимум 24 символа')
    .regex(/^[A-Za-z0-9._-]+$/, 'Только буквы, цифры, точки, дефис и подчёркивание'),
  password: z
    .string()
    .min(config.auth.passwordMinLength, `Пароль: минимум ${config.auth.passwordMinLength} символов`)
    .max(config.auth.passwordMaxLength),
});

/**
 * `/api/auth/*` — единственная публичная поверхность аутентификации.
 * Публичной регистрации (`/api/auth/register`) нет: аккаунты создаются по
 * приглашению (`/api/invitations/*`) или CLI `create-user`.
 */
export async function registerAuthRoutes(app: FastifyInstance, deps: AuthDeps): Promise<void> {
  const { users, sessions } = deps;

  /**
   * Bootstrap первого пользователя через форму регистрации.
   *
   * Публичной регистрации нет, но пока в системе нет ни одного аккаунта,
   * показывается форма создания владельца системы. Как только пользователь
   * создан, эндпоинт отвечает `setupRequired: false` и форма исчезает.
   */
  app.get('/api/auth/setup', async (_request, reply) => {
    return reply.send({ setupRequired: users.count() === 0 });
  });

  app.post('/api/auth/setup', async (request, reply) => {
    if (users.count() > 0) {
      return reply.code(409).send({ error: 'Первый пользователь уже создан' });
    }

    const parsed = registerSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send(validationPayload(parsed.error));
    }
    const { email, username, password } = parsed.data;

    // Гонка двух первых запросов: UNIQUE в БД отсекает второго.
    const passwordHash = await hashPassword(password);
    let user;
    try {
      user = users.create({ email, username, passwordHash });
    } catch (error) {
      if (String(error).includes('UNIQUE')) {
        // Уточняем, какое поле занято, чтобы сообщение встало под ним.
        const fields: Record<string, string> = {};
        if (users.findByEmail(email)) fields.email = 'Этот email уже занят';
        if (users.findByUsername(username)) fields.username = 'Это имя пользователя уже занято';
        return reply.code(409).send({
          error: 'Пользователь с таким email или именем уже существует',
          ...Object.keys(fields).length > 0 ? { fields } : {},
        });
      }
      throw error;
    }

    const { token, expiresAt } = sessions.create(user.id, config.auth.sessionTtlMs);
    setSessionCookie(reply, token, expiresAt);
    return reply.code(201).send({ user: toPublicUser(user) });
  });

  app.post(
    '/api/auth/login',
    {
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '15 minutes',
        },
      },
    },
    async (request, reply) => {
      const parsed = loginSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send(validationPayload(parsed.error));
      }
      const { email, password } = parsed.data;

      const user = users.findByEmail(email);
      // Всегда выполняем сравнение хэша, чтобы время ответа не выдавало
      // существование аккаунта.
      const hash = user?.password_hash ?? 'scrypt$16384$8$1$00$00';
      const ok = await verifyPassword(password, hash);

      if (!user || !ok) {
        return reply.code(401).send({ error: 'Неверный email или пароль' });
      }

      const { token, expiresAt } = sessions.create(user.id, config.auth.sessionTtlMs);
      setSessionCookie(reply, token, expiresAt);

      return reply.send({ user: toPublicUser(user) });
    },
  );

  app.post('/api/auth/logout', async (request, reply) => {
    const token = request.cookies[config.auth.cookieName];
    if (token) sessions.deleteByToken(token);
    clearSessionCookie(reply);
    return reply.send({ ok: true });
  });

  app.get('/api/auth/me', { preHandler: app.authenticate }, async (request, reply) => {
    const user = request.userId ? users.findById(request.userId) : undefined;
    if (!user) {
      clearSessionCookie(reply);
      return reply.code(401).send({ error: 'Требуется авторизация' });
    }
    return reply.send({ user: toPublicUser(user) });
  });
}
