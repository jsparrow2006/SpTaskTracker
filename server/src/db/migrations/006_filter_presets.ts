import type { Migration } from './types.js';

/**
 * Пресеты фильтров задач: сохранённые наборы фильтров доски/списка.
 *
 * Пресеты личные (на пользователя) и привязаны к проекту — фильтры содержат
 * ID колонок/версий/исполнителей конкретного проекта. Уникальность имени —
 * внутри пары (user_id, project_id); `filters` — JSON со значениями
 * `TaskFilterValues`.
 */
export const filterPresets: Migration = {
  id: '006',
  name: 'filter_presets',
  up(db): void {
    db.exec(`
      CREATE TABLE filter_presets (
        id         TEXT PRIMARY KEY,
        user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name       TEXT NOT NULL,
        filters    TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE (user_id, project_id, name)
      );

      CREATE INDEX idx_filter_presets_user_project ON filter_presets(user_id, project_id);
    `);
  },
};
