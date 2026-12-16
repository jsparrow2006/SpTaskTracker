import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import { useEffect } from 'react';
import { useAuthStore } from '../stores/authStore';
import { useProjectStore } from '../stores/projectStore';
import { ProjectsPage } from '../pages/ProjectsPage';
import { ProjectLayout } from '../pages/ProjectLayout';
import { InvitePage } from '../pages/InvitePage';
import { NotFoundPage } from '../pages/NotFoundPage';
import styles from './AppRoutes.module.scss';

export function AppRoutes(): React.JSX.Element {
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const projects = useProjectStore((state) => state.projects);
  const loadProjects = useProjectStore((state) => state.loadProjects);
  const resetProjects = useProjectStore((state) => state.reset);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  const handleLogout = async (): Promise<void> => {
    await logout();
    resetProjects();
  };

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <a className={styles.brand} href="/projects">
          SpTaskTracker
        </a>
        <div className={styles.user}>
          <span className={styles.username}>{user?.username}</span>
          <button type="button" className={styles.logout} onClick={() => void handleLogout()}>
            Выйти
          </button>
        </div>
      </header>
      <Routes>
        <Route path="/" element={<Navigate to="/projects" replace />} />
        <Route path="/invite/:token" element={<InvitePage />} />
        <Route path="/projects" element={<ProjectsPage projects={projects} />} />
        <Route path="/projects/:projectId/*" element={<ProjectLayout />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </div>
  );
}

export function useProjectId(): string {
  const { projectId } = useParams();
  return projectId ?? '';
}
