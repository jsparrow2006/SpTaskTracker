/** Конфигурация сервера. Значения берутся из окружения; см. `.env.example`. */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/**
 * Загрузить `.env` до того, как что-то прочитает `process.env`.
 *
 * `config` вычисляется на уровне модуля, поэтому вызов `loadEnvFile()` в
 * `index.ts` выполнился бы уже после захвата значений. cwd при запуске через
 * `npm run dev -w server` — `server/`, а `.env` лежит в корне репозитория, так
 * что поиск идёт по нескольким известным путям.
 */
function loadEnvFile(): void {
  const here = import.meta.dirname;
  const candidates = [
    resolve(here, '.env'),
    resolve(here, '../../.env'),
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '../.env'),
  ];

  for (const file of candidates) {
    if (existsSync(file)) {
      process.loadEnvFile(file);
      return;
    }
  }
}

loadEnvFile();

const env = process.env;

const str = (name: string, fallback: string): string => (env[name] ?? fallback).trim();

const int = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

/**
 * Корень монорепозитория: ближайший вверх по cwd каталог с `package.json`,
 * у которого есть `workspaces`. Нужен, чтобы относительные пути (`DB_PATH`,
 * `UPLOAD_DIR`, `STATIC_DIR`) указывали в одну и ту же точку и в dev
 * (`cwd = server/`), и при запуске сборки из корня.
 */
function findRepoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    const manifest = resolve(dir, 'package.json');
    if (existsSync(manifest)) {
      try {
        const parsed = JSON.parse(readFileSync(manifest, 'utf8')) as { workspaces?: unknown };
        if (Array.isArray(parsed.workspaces)) return dir;
      } catch {
        // Не наш манифест — идём выше.
      }
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

const repoRoot = findRepoRoot();

/**
 * Путь относительно корня репозитория, если задан относительный; абсолютный
 * путь возвращается как есть. Пустое значение окружения — fallback.
 */
const fromRoot = (value: string, fallback: string): string => {
  const raw = value.trim() || fallback;
  if (raw === ':memory:') return raw;
  return resolve(repoRoot, raw);
};

export const config = {
  port: int(env.PORT, 8787),
  host: str('HOST', '0.0.0.0'),

  /**
   * Собранный SPA (`client/dist`). Каталог опционален: в dev его раздаёт Vite,
   * отсутствие — не ошибка, статика просто не подключается.
   */
  staticDir: fromRoot(str('STATIC_DIR', ''), './client/dist'),

  db: {
    /** Файл SQLite. `:memory:` используется тестами. */
    path: fromRoot(str('DB_PATH', ''), './data/app.db'),
  },

  uploads: {
    /** Каталог файлов логотипов и загруженных вложений. */
    dir: fromRoot(str('UPLOAD_DIR', ''), './data/uploads'),
    /** Лимит размера логотипа. */
    maxBytes: 2 * 1024 * 1024,
    /** Лимит размера вложения задачи/документа (изображение, файл). */
    maxFileBytes: 10 * 1024 * 1024,
  },

  auth: {
    cookieName: str('AUTH_COOKIE_NAME', 'sptt_sid'),
    /** Скользящий срок жизни сессии. */
    sessionTtlMs: int(env.SESSION_TTL_DAYS, 30) * 86_400_000,
    passwordMinLength: 8,
    passwordMaxLength: 128,
    /** Рабочие факторы scrypt — хранятся рядом с каждым хэшем. */
    scrypt: { N: 16_384, r: 8, p: 1, keyLength: 64 },
  },
} as const;

export type AppConfig = typeof config;
