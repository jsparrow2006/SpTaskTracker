import { useCallback, useEffect, useRef } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useProjectStore } from '../stores/projectStore';
import { useTaskViewStore } from '../stores/taskViewStore';
import { loadTaskView, saveTaskView, type TaskViewMode } from '../lib/taskFilters';
import { TaskToolbar } from '../components/task/TaskToolbar';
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
  // Ref-ы для callback-ref строки задач (см. измерение --task-toolbar-h ниже).
  const toolbarNode = useRef<HTMLDivElement | null>(null);
  const toolbarObserver = useRef<ResizeObserver | null>(null);

  // Страницы задач (доска/список) рендерят общую строку: вид + фильтры + создание.
  const isTaskView = /\/(board|list)\/?$/.test(location.pathname);
  const mode: TaskViewMode = location.pathname.endsWith('/list') ? 'list' : 'board';

  useEffect(() => {
    if (projectId) {
      void loadProject(projectId);
      void loadTasks(projectId);
      useTaskViewStore.getState().init(projectId);
    }
  }, [projectId, loadProject, loadTasks]);

  // Режим отображения (доска/список) сохраняется при перезагрузке.
  useEffect(() => {
    if (projectId && isTaskView) saveTaskView(projectId, { mode });
  }, [projectId, isTaskView, mode]);

  // Высота строки задач нужна дроверу задачи, чтобы начинаться под ней.
  // Callback-ref: измеряем в момент монтирования/resize (у эффекта по
  // [isTaskView] был ранний return до загрузки проекта — высота оставалась 0).
  const toolbarRef = useCallback((el: HTMLDivElement | null) => {
    const root = document.documentElement;
    if (!toolbarObserver.current) {
      toolbarObserver.current = new ResizeObserver(() => {
        const node = toolbarNode.current;
        if (node) root.style.setProperty('--task-toolbar-h', `${node.offsetHeight}px`);
      });
    }
    toolbarNode.current = el;
    if (el) {
      root.style.setProperty('--task-toolbar-h', `${el.offsetHeight}px`);
      toolbarObserver.current.observe(el);
    } else {
      root.style.setProperty('--task-toolbar-h', '0px');
    }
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
      {isTaskView ? (
        <div ref={toolbarRef} className={styles.toolbar}>
          <TaskToolbar mode={mode} />
        </div>
      ) : null}

      <div className={styles.content}>
        <Routes>
          {/* Индекс проекта открывает последний выбранный вид (доска/список). */}
          <Route index element={<Navigate to={loadTaskView(projectId).mode} replace />} />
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
