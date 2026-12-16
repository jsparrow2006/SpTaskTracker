import { useEffect, useRef } from 'react';
import { NavLink, Navigate, Outlet, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useProjectStore } from '../stores/projectStore';
import { TaskDetail } from '../components/task/TaskDetail';
import { BoardPage } from './BoardPage';
import { ListPage } from './ListPage';
import { DocsPage } from './DocsPage';
import { SettingsPage } from './SettingsPage';
import { TaskCreatePage } from './TaskCreatePage';
import { TaskPage } from './TaskPage';
import { NotFoundPage } from './NotFoundPage';
import styles from './ProjectLayout.module.scss';

export function ProjectLayout(): React.JSX.Element {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const current = useProjectStore((state) => state.current);
  const loading = useProjectStore((state) => state.loading);
  const error = useProjectStore((state) => state.error);
  const loadProject = useProjectStore((state) => state.loadProject);
  const loadTasks = useProjectStore((state) => state.loadTasks);
  const projectId = location.pathname.split('/')[2] ?? '';
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (projectId) {
      void loadProject(projectId);
      void loadTasks(projectId);
    }
  }, [projectId, loadProject, loadTasks]);

  // Высота шапки нужна дроверу задачи, чтобы начинаться под ней, а не перекрывать.
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const update = (): void => {
      document.documentElement.style.setProperty('--project-header-h', `${el.offsetHeight}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  if (loading && !current) return <main className={styles.loading}>Загрузка проекта…</main>;
  if (error && !current) return <main className={styles.loading}>{error}</main>;
  if (!current) return <NotFoundPage />;

  const task = searchParams.get('task');
  const openTask = (taskId: string | null): void => {
    const next = new URLSearchParams(searchParams);
    if (taskId) next.set('task', taskId);
    else next.delete('task');
    navigate({ pathname: location.pathname, search: next.toString() ? `?${next.toString()}` : '' });
  };

  return (
    <div className={styles.layout}>
      <header ref={headerRef} className={styles.projectHeader}>
        <div className={styles.projectIdentity}>
          {current.project.logoUrl ? (
            <img className={styles.projectLogo} src={current.project.logoUrl} alt="Логотип проекта" />
          ) : (
            <span className={styles.projectLogo}>{current.project.prefix}</span>
          )}
          <div>
            <h1>{current.project.name}</h1>
            <span>{current.project.prefix} · {current.role}</span>
          </div>
        </div>
        <nav className={styles.tabs}>
          <NavLink to={`/projects/${projectId}/board`} className={({ isActive }) => (isActive ? styles.active : undefined)}>Доска</NavLink>
          <NavLink to={`/projects/${projectId}/list`} className={({ isActive }) => (isActive ? styles.active : undefined)}>Список</NavLink>
          <NavLink to={`/projects/${projectId}/docs`} className={({ isActive }) => (isActive ? styles.active : undefined)}>Документы</NavLink>
          {current.role === 'owner' || current.role === 'admin' ? (
            <NavLink to={`/projects/${projectId}/settings`} className={({ isActive }) => (isActive ? styles.active : undefined)}>Настройки</NavLink>
          ) : null}
        </nav>
      </header>

      <div className={styles.content}>
        <Routes>
          <Route index element={<Navigate to="board" replace />} />
          <Route path="board" element={<BoardPage openTask={openTask} />} />
          <Route path="list" element={<ListPage openTask={openTask} activeTaskId={task} />} />
          <Route path="tasks/new" element={<TaskCreatePage />} />
          <Route path="tasks/:taskId" element={<TaskPage />} />
          <Route path="docs/*" element={<DocsPage />} />
          <Route path="settings/*" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </div>

      {/* Единый просмотр задачи для доски и списка: `?task=<id>`. */}
      {task ? <TaskDetail taskId={task} onClose={() => openTask(null)} onOpenTask={openTask} /> : null}
    </div>
  );
}
