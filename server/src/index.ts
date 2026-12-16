/**
 * SpTaskTracker API.
 *
 * Отвечает за аутентификацию (SQLite-аккаунты + cookie-сессии), доменные
 * маршруты и раздачу собранного SPA в production. Всё, кроме `/api/health`,
 * `/api/auth/*` и публичных `/api/invitations/*`, требует сессию.
 */

// `.env` загружается в `config/index.ts` — он должен выполниться до чтения
// `process.env`; импорт config здесь — именно то место.

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import { config } from './config/index.js';
import { buildApp } from './app.js';

async function main(): Promise<void> {
  const { app, db } = await buildApp({ logger: true });

  // --- static web UI (production) -------------------------------------------
  // Регистрируется ВНЕ защищённого scope: оболочка SPA должна грузиться до
  // сессии, иначе экран входа никогда не отрисуется. Все data-эндпоинты за ней
  // по-прежнему защищены.
  const staticRoot = resolve(config.staticDir);
  if (existsSync(staticRoot)) {
    await app.register(fastifyStatic, {
      root: staticRoot,
      prefix: '/',
      index: ['index.html'],
    });

    // SPA fallback: любой не-API GET, не являющийся реальным файлом, отдаёт
    // index.html, чтобы клиентские маршруты переживали перезагрузку. API-пути
    // продолжают отдавать JSON 404.
    app.setNotFoundHandler((request, reply) => {
      const wantsHtml = request.method === 'GET' && !request.url.startsWith('/api');
      if (!wantsHtml) {
        void reply.code(404).send({ error: 'Не найдено' });
        return;
      }
      void reply.sendFile('index.html');
    });

    app.log.info(`serving static UI from ${staticRoot}`);
  } else {
    app.log.warn(
      `static UI disabled — каталог не найден: ${staticRoot} (STATIC_DIR=${config.staticDir})`,
    );
  }

  await app.listen({ port: config.port, host: config.host });
  app.log.info(`listening on http://${config.host}:${config.port} · db=${config.db.path}`);

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info(`${signal} received, shutting down`);
    await app.close();
    db.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error('fatal:', error);
  process.exit(1);
});
