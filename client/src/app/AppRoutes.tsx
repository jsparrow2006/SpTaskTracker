import { Link, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { useEffect } from 'react';
import { useAuthStore } from '../stores/authStore';
import { useProjectStore } from '../stores/projectStore';
import { ProjectsPage } from '../pages/ProjectsPage';
import { ProjectLayout } from '../pages/ProjectLayout';
import { InvitePage } from '../pages/InvitePage';
import { AppSettingsPage } from '../pages/AppSettingsPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { BurgerMenu } from '../components/ui/BurgerMenu';
import { syncDocumentChrome } from '../lib/pageTitle';
import styles from './AppRoutes.module.scss';

/**
 * Единая шапка приложения: логотип проекта (или дефолтный), «SpTaskTracker»
 * и название выбранного проекта. Навигация — в бургер-меню справа.
 */
export function AppRoutes(): React.JSX.Element {
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const projects = useProjectStore((state) => state.projects);
  const current = useProjectStore((state) => state.current);
  const loadProjects = useProjectStore((state) => state.loadProjects);
  const resetProjects = useProjectStore((state) => state.reset);
  const location = useLocation();

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  // Проект определяем по URL: /projects/<id>/…; на глобальных страницах
  // (/settings, /projects) показываем последний открытый проект из стора —
  // так из общих настроек в проект возвращается в один клик.
  const segments = location.pathname.split('/');
  const urlProjectId = segments[1] === 'projects' && segments[2] ? segments[2] : '';
  const project = current && (urlProjectId ? current.project.id === urlProjectId : true) ? current.project : null;
  const role = project ? current?.role : null;

  // Заголовок вкладки и фавикон повторяют шапку: при смене проекта или
  // маршрута фавикон становится логотипом проекта (иначе дефолтный).
  const projectName = project?.name ?? null;
  const logoUrl = project?.logoUrl ?? null;
  useEffect(() => {
    syncDocumentChrome(location.pathname, projectName, logoUrl);
  }, [location.pathname, projectName, logoUrl]);

  const handleLogout = async (): Promise<void> => {
    await logout();
    resetProjects();
  };

  // Ссылки бургер-меню: разделы последнего открытого проекта (чтобы возвращаться
  // из общих настроек в один клик) + список проектов.
  // Доска/Список в меню не дублируем — возврат в проект идёт по имени проекта
  // в шапке (ссылка на доску), переключатель вида — в строке задач.
  const links = [
    ...(project
      ? [
          { to: `/projects/${project.id}/docs`, label: 'Документы' },
          ...(role === 'owner' || role === 'admin'
            ? [{ to: `/projects/${project.id}/settings`, label: 'Настройки проекта' }]
            : []),
        ]
      : []),
    { to: '/projects', label: 'Проекты' },
    { to: '/settings/invites', label: 'Настройки приложения' },
  ];

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <Link className={styles.brand} to="/projects">
          <img className={styles.logo} src={project?.logoUrl ?? '/logo-default.svg'} alt="" />
          <span className={styles.brandName}>SpTaskTracker</span>
        </Link>
        {project ? (
          // Имя проекта — ссылка на его доску: быстрый возврат из глобальных страниц.
          <Link className={styles.projectName} to={`/projects/${project.id}/board`} title="Вернуться в проект">
            {project.name}
          </Link>
        ) : null}
        <BurgerMenu
          links={links}
          username={user?.username ?? null}
          onLogout={() => void handleLogout()}
        />
      </header>
      <Routes>
        <Route path="/" element={<Navigate to="/projects" replace />} />
        <Route path="/invite/:token" element={<InvitePage />} />
        <Route path="/projects" element={<ProjectsPage projects={projects} />} />
        <Route path="/projects/:projectId/*" element={<ProjectLayout />} />
        <Route path="/settings/*" element={<AppSettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </div>
  );
}

export function useProjectId(): string {
  const { projectId } = useParams();
  return projectId ?? '';
}
