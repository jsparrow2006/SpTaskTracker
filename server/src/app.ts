import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import { config } from './config/index.js';
import { openDatabase, type Db } from './db/sqlite.js';
import { createRepositories } from './server/context.js';
import { registerAuth, registerAuthRoutes } from './auth/index.js';
import { registerApiRoutes } from './api/routes.js';
import { registerInvitationRoutes } from './api/invitations.js';
import { registerAppSettingsRoutes } from './api/appSettings.js';
import { registerMcpRoutes } from './mcp/server.js';
import { ApiError } from './api/errors.js';

export interface BuildAppOptions {
  /**
   * Путь к SQLite или `:memory:`. По умолчанию — `config.db.path`.
   * Тесты передают `:memory:`, чтобы не трогать файловую БД.
   */
  dbPath?: string;
  logger?: boolean;
}

export interface BuiltApp {
  app: FastifyInstance;
  db: Db;
  users: ReturnType<typeof createRepositories>['users'];
  sessions: ReturnType<typeof createRepositories>['sessions'];
}

/**
 * Собрать Fastify-приложение без `listen` — используется и `index.ts`, и
 * HTTP-тесты через `app.inject`.
 */
export async function buildApp(options: BuildAppOptions = {}): Promise<BuiltApp> {
  const app = Fastify({
    logger: options.logger === true ? { level: process.env.LOG_LEVEL ?? 'info' } : false,
  });

  await app.register(cookie, {});
  await app.register(multipart, { limits: { fileSize: config.uploads.maxFileBytes, files: 1 } });
  await app.register(rateLimit, { global: false });

  const db = openDatabase(options.dbPath ?? config.db.path);
  const repos = createRepositories(db);

  const pruned = repos.sessions.deleteExpired();
  if (pruned > 0 && options.logger === true) {
    app.log.info(`pruned ${pruned} expired session(s)`);
  }

  registerAuth(app, { users: repos.users, sessions: repos.sessions });
  await registerAuthRoutes(app, { users: repos.users, sessions: repos.sessions });

  app.get('/api/health', async () => ({ ok: true }));

  registerApiRoutes(app, repos);
  registerInvitationRoutes(app, repos);
  registerAppSettingsRoutes(app, repos);
  registerMcpRoutes(app, repos);

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      void reply.code(error.statusCode).send({ error: error.message, ...(error.code ? { code: error.code } : {}) });
      return;
    }
    request.log.error(error);
    void reply.code(500).send({ error: 'Внутренняя ошибка сервера' });
  });

  return { app, db, users: repos.users, sessions: repos.sessions };
}
