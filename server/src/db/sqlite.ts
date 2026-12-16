import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { DatabaseSync as DatabaseSyncClass, StatementSync } from 'node:sqlite';
import { runMigrations } from './migrations/runner.js';

/**
 * `node:sqlite` загружается во время выполнения, а не статическим импортом.
 *
 * esbuild не знает этот модуль и превращает `node:sqlite` в голый спецификатор,
 * который собранный бандл не сможет разрешить. `process.getBuiltinModule`
 * прячет имя от бандлера; типы берутся через `import type` и стираются при
 * компиляции.
 */
const sqlite = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite') | undefined;
if (!sqlite) {
  throw new Error(
    `node:sqlite недоступен (Node ${process.version}). ` +
      'Нужен Node >= 22.5 — выполните `nvm use` в корне репозитория.',
  );
}
const { DatabaseSync } = sqlite;

export interface DbStatement {
  /** `unknown`, а не `Record<string, unknown>`: репозитории приводят строки к своим интерфейсам. */
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): { changes: number; lastInsertRowid: number };
}

export interface Db {
  exec(sql: string): void;
  prepare(sql: string): DbStatement;
  /** `PRAGMA <statement>` — у `node:sqlite` нет отдельного хелпера. */
  pragma(statement: string): void;
  /** Обернуть `fn` в транзакцию; вложенность безопасна (savepoint). */
  transaction<T>(fn: () => T): () => T;
  close(): void;
}

/**
 * `node:sqlite` отдаёт `changes`/`lastInsertRowid` как `number | bigint`.
 * Репозитории ожидают обычные числа, поэтому нормализуем здесь один раз.
 */
function wrapStatement(statement: StatementSync, sql: string): DbStatement {
  return {
    get: (...params) => statement.get(...(bindParams(sql, params) as never[])) as unknown,
    all: (...params) => statement.all(...(bindParams(sql, params) as never[])) as unknown[],
    run: (...params) => {
      const result = statement.run(...(bindParams(sql, params) as never[]));
      return {
        changes: Number(result.changes),
        lastInsertRowid: Number(result.lastInsertRowid),
      };
    },
  };
}

/**
 * Отбросить именованные параметры, которые SQL-запрос не использует.
 *
 * Репозитории передают целые объекты (форма `INSERT`) в `UPDATE` с немногими
 * полями. `better-sqlite3` молча игнорировал лишние ключи, `node:sqlite` бросает
 * `Unknown named parameter`. Фильтрация здесь сохраняет мягкое поведение.
 */
function bindParams(sql: string, params: unknown[]): unknown[] {
  const [first, ...rest] = params;
  if (!isNamedBag(first)) return params;

  const referenced = new Set(sql.match(/[:@$][A-Za-z_]\w*/g) ?? []);
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(first)) {
    const matches =
      referenced.has(key) ||
      referenced.has(`@${key}`) ||
      referenced.has(`:${key}`) ||
      referenced.has(`$${key}`);
    if (matches) kept[key] = value;
  }
  return [kept, ...rest];
}

function isNamedBag(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Uint8Array) &&
    !(value instanceof Date)
  );
}

class SqliteDb implements Db {
  private txnDepth = 0;

  constructor(private readonly db: DatabaseSyncClass) {}

  exec(sql: string): void {
    this.db.exec(sql);
  }

  prepare(sql: string): DbStatement {
    return wrapStatement(this.db.prepare(sql), sql);
  }

  pragma(statement: string): void {
    this.db.exec(`PRAGMA ${statement}`);
  }

  transaction<T>(fn: () => T): () => T {
    return () => {
      // SAVEPOINT, а не BEGIN: вложенный `transaction()` иначе падает с
      // "cannot start a transaction within a transaction".
      const savepoint = `sptt_${(this.txnDepth += 1)}`;
      this.db.exec(`SAVEPOINT ${savepoint}`);
      try {
        const result = fn();
        this.db.exec(`RELEASE ${savepoint}`);
        return result;
      } catch (error) {
        this.db.exec(`ROLLBACK TO ${savepoint}`);
        this.db.exec(`RELEASE ${savepoint}`);
        throw error;
      } finally {
        this.txnDepth -= 1;
      }
    };
  }

  close(): void {
    this.db.close();
  }
}

export function openDatabase(path: string): Db {
  if (path !== ':memory:') {
    mkdirSync(dirname(resolve(path)), { recursive: true });
  }

  const db = new SqliteDb(new DatabaseSync(path));
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  runMigrations(db);
  return db;
}
