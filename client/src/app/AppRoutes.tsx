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

  // Проект определяем по URL: /projects/<id>/…
  const segments = location.pathname.split('/');
  const projectId = segments[1] === 'projects' && segments[2] ? segments[2] : '';
  const project = current && current.project.id === projectId ? current.project : null;
  const role = project ? current?.role : null;

  const handleLogout = async (): Promise<void> => {
    await logout();
    resetProjects();
  };

  // Ссылки бургер-меню: разделы проекта (если он открыт) + список проектов.
  // Доска/Список в меню не дублируем — они в переключателе строки задач.
  const links = [
    ...(projectId
      ? [
          { to: `/projects/${projectId}/docs`, label: 'Документы' },
          ...(role === 'owner' || role === 'admin'
            ? [{ to: `/projects/${projectId}/settings`, label: 'Настройки' }]
            : []),
        ]
      : []),
    { to: '/projects', label: 'Проекты' },
    { to: '/settings', label: 'Настройки приложения' },
  ];

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <Link className={styles.brand} to="/projects">
          <img className={styles.logo} src={project?.logoUrl ?? '/logo-default.svg'} alt="" />
          <span className={styles.brandName}>SpTaskTracker</span>
        </Link>
        {project ? <span className={styles.projectName}>{project.name}</span> : null}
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
        <Route path="/settings" element={<AppSettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </div>
  );
}

export function useProjectId(): string {
  const { projectId } = useParams();
  return projectId ?? '';
}
