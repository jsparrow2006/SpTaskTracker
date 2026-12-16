import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { TaskDto } from '@sptt/shared';
import { matchesTaskFilters } from '../lib/taskFilters';
import { useProjectStore } from '../stores/projectStore';
import { useTaskViewStore } from '../stores/taskViewStore';
import styles from './ListPage.module.scss';

interface ListProps {
  openTask: (taskId: string | null) => void;
  activeTaskId: string | null;
}

/**
 * Списочный вид. Просмотр задачи — общий дровер `TaskDetail` (рендерит
 * ProjectLayout), строка с видом/фильтрами/созданием — общая `TaskToolbar`.
 */
export function ListPage({ openTask, activeTaskId }: ListProps): React.JSX.Element {
  const current = useProjectStore((state) => state.current);
  const tasks = useProjectStore((state) => state.tasks);
  const filters = useTaskViewStore((state) => state.filters);
  const projectId = current?.project.id ?? '';

  const statusName = (id: string): string => current?.statuses.find((status) => status.id === id)?.name ?? '—';
  const versionName = (id: string | null): string => (id ? current?.versions.find((version) => version.id === id)?.name ?? '—' : 'Без версии');
  const typeOf = (id: string): { name: string; color: string } | null => {
    const type = current?.types.find((item) => item.id === id);
    return type ? { name: type.name, color: type.color } : null;
  };

  const filtered = useMemo(() => {
    const result = tasks.filter((task) => matchesTaskFilters(task, filters));
    result.sort((a, b) => {
      if (filters.sort === 'title') return a.title.localeCompare(b.title, 'ru');
      if (filters.sort === 'updated') return b.updatedAt - a.updatedAt;
      return a.number - b.number;
    });
    return result;
  }, [tasks, filters]);

  return (
    <div className={styles.page}>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Ключ</th>
              <th>Название</th>
              <th>Тип</th>
              <th>Колонка</th>
              <th>Родитель</th>
              <th>Версия</th>
              <th>Исполнитель</th>
              <th>Обновлено</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((task: TaskDto) => {
              const type = typeOf(task.typeId);
              return (
                <tr key={task.id} className={task.id === activeTaskId ? styles.activeRow : undefined} onClick={() => openTask(task.id)}>
                  <td className={styles.key}>
                    <Link
                      to={`/projects/${projectId}/tasks/${task.id}`}
                      onClick={(event) => event.stopPropagation()}
                    >
                      {task.key}
                    </Link>
                  </td>
                  <td><strong>{task.title}</strong></td>
                  <td>
                    {type ? (
                      <span className={styles.typeCell}>
                        <i style={{ background: type.color }} />
                        {type.name}
                      </span>
                    ) : '—'}
                  </td>
                  <td>{statusName(task.statusId)}</td>
                  <td className={styles.parent}>
                    {task.parentId ? (
                      <Link
                        to={`/projects/${projectId}/tasks/${task.parentId}`}
                        onClick={(event) => event.stopPropagation()}
                      >
                        ↳ {current?.project.prefix}-{task.parentNumber} {task.parentTitle ?? ''}
                      </Link>
                    ) : '—'}
                  </td>
                  <td>{versionName(task.versionId)}</td>
                  <td>{task.assigneeUsername ?? '—'}</td>
                  <td>{new Date(task.updatedAt).toLocaleDateString('ru-RU')}</td>
                </tr>
              );
            })}
            {filtered.length === 0 ? <tr><td colSpan={8} className={styles.empty}>Задачи не найдены.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
