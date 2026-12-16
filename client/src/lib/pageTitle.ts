/**
 * Заголовки вкладок и фавикон приложения.
 *
 * Заголовок — `<Раздел> — <Проект> — SpTaskTracker` на страницах проекта
 * (меняется при переключении проектов), на глобальных страницах — без имени
 * проекта. Фавикон повторяет логотип из шапки: логотип открытого проекта
 * или дефолтный.
 */

const BRAND = 'SpTaskTracker';

/** Раздел по pathname: board/list/docs/settings/tasks… */
function sectionOf(pathname: string): string | null {
  const segments = pathname.split('/').filter(Boolean);
  if (segments[0] === 'settings') return 'Настройки приложения';
  if (segments[0] === 'projects') {
    if (!segments[1]) return 'Проекты';
    // /projects/<id>/<section>/… — страницы проекта.
    switch (segments[2]) {
      case undefined:
        return null;
      case 'board':
        return 'Доска';
      case 'list':
        return 'Список';
      case 'docs':
        return 'Документы';
      case 'settings':
        return 'Настройки проекта';
      case 'tasks':
        return segments[3] === 'new' ? 'Новая задача' : 'Задача';
      default:
        return null;
    }
  }
  return null;
}

/** Имя проекта в заголовке — только когда открыт сам проект. */
function projectInTitle(pathname: string, projectName: string | null): string | null {
  const segments = pathname.split('/').filter(Boolean);
  return segments[0] === 'projects' && segments[1] ? projectName : null;
}

export function formatPageTitle(pathname: string, projectName: string | null): string {
  const parts = [sectionOf(pathname), projectInTitle(pathname, projectName), BRAND].filter(
    (part): part is string => Boolean(part),
  );
  return parts.join(' — ');
}

/** Обновить <title> и фавикон. Вызывать при смене маршрута/проекта. */
export function syncDocumentChrome(pathname: string, projectName: string | null, logoUrl: string | null): void {
  document.title = formatPageTitle(pathname, projectName);

  const favicon = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
  const next = logoUrl ?? '/logo-default.svg';
  if (favicon && favicon.href !== new URL(next, location.origin).href) {
    favicon.href = next;
  }
}
