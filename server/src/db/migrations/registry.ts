import { baseline } from './001_baseline.js';
import { projectsTasks } from './002_projects_tasks.js';
import { commentsFiles } from './003_comments_files.js';
import { filesLinks } from './004_files_links.js';
import { appSettings } from './005_app_settings.js';
import { filterPresets } from './006_filter_presets.js';
import { mcpTokenValue } from './007_mcp_token_value.js';
import { documentsNumberSections } from './008_documents_number_sections.js';
import type { Migration } from './types.js';

/**
 * Упорядоченный реестр применяемых однажды шагов схемы.
 *
 * Добавление изменения схемы: новый файл `NNN_имя.ts`, экспортирующий
 * `Migration`, и одна запись здесь. Раннер применяет недостающие шаги из
 * `schema_migrations` при старте процесса — деплоя и перезапуска достаточно.
 *
 * Никогда не редактируйте и не перенумеровывайте уже применённый шаг: он не
 * выполнится повторно; исправление — в новом шаге.
 */
export const MIGRATIONS: readonly Migration[] = [
  baseline,
  projectsTasks,
  commentsFiles,
  filesLinks,
  appSettings,
  filterPresets,
  mcpTokenValue,
  documentsNumberSections,
];
