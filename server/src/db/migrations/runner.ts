import type { Db } from '../sqlite.js';
import { MIGRATIONS } from './registry.js';
import type { Migration } from './types.js';

/**
 * Применить все миграции, которых нет в `schema_migrations`.
 *
 * Вызывается из `openDatabase`, то есть при старте каждого процесса, который
 * трогает БД. Каждый шаг идёт в одной транзакции вместе со своей записью в
 * `schema_migrations`: падение посреди шага откатывает всё, и шаг повторится
 * при следующем старте.
 */
export function runMigrations(db: Db, migrations: readonly Migration[] = MIGRATIONS): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id         TEXT PRIMARY KEY,
      name       TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

  for (const migration of migrations) {
    if (isApplied(db, migration.id)) continue;
    if (migration.foreignKeysOff) {
      db.pragma('foreign_keys = OFF');
      try {
        applyOnce(db, migration);
      } finally {
        db.pragma('foreign_keys = ON');
      }
    } else {
      applyOnce(db, migration);
    }
  }
}

function applyOnce(db: Db, migration: Migration): void {
  db.exec('BEGIN IMMEDIATE');
  try {
    // Повторная проверка внутри write-lock: другой процесс мог применить шаг
    // между `isApplied` вызывающего кода и BEGIN.
    if (!isApplied(db, migration.id)) {
      migration.up(db);
      db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(
        migration.id,
        migration.name,
        Date.now(),
      );
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function isApplied(db: Db, id: string): boolean {
  return db.prepare('SELECT 1 FROM schema_migrations WHERE id = ?').get(id) !== undefined;
}
