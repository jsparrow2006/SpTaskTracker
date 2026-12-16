import type { Db } from '../sqlite.js';

/**
 * Один применяемый однажды шаг схемы.
 *
 * Миграции лежат в `server/src/db/migrations/` и выполняются при старте
 * процесса (`openDatabase` → `runMigrations`), поэтому деплоя кода достаточно,
 * чтобы обновить БД — копия БД не нужна.
 */
export interface Migration {
  /**
   * Идентичность, хранимая в `schema_migrations.id`. Номер в начале имени
   * файла (`001_baseline.ts` → `'001'`). Никогда не переиспользовать и не
   * перенумеровывать уже применённый id.
   */
  id: string;
  /** Человекочитаемое имя для `schema_migrations.name`. */
  name: string;
  /**
   * Для пересборки таблиц (`CREATE new → INSERT SELECT → DROP → RENAME`):
   * `PRAGMA foreign_keys` внутри транзакции не действует, поэтому раннер
   * выключает его вокруг шага. Индексы/триггеры при пересборке не переживают
   * шаг — пересоздавайте их внутри шага.
   */
  foreignKeysOff?: boolean;
  up(db: Db): void;
}
