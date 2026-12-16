import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { TaskDto } from '@sptt/shared';
import { useProjectStore } from '../stores/projectStore';
import styles from './ListPage.module.scss';

interface ListProps {
  openTask: (taskId: string | null) => void;
  activeTaskId: string | null;
}

/**
 * Списочный вид. Просмотр задачи — общий дровер `TaskDetail` (рендерит
 * ProjectLayout), здесь только фильтры, таблица и кнопка создания.
 */
export function ListPage({ openTask, activeTaskId }: ListProps): React.JSX.Element {
  const current = useProjectStore((state) => state.current);
  const tasks = useProjectStore((state) => state.tasks);
  const [query, setQuery] = useState('');
  const [statusId, setStatusId] = useState('');
  const [versionId, setVersionId] = useState('');
  const [sort, setSort] = useState<'key' | 'title' | 'updated'>('key');
  const projectId = current?.project.id ?? '';

  const statusName = (id: string): string => current?.statuses.find((status) => status.id === id)?.name ?? '—';
  const versionName = (id: string | null): string => (id ? current?.versions.find((version) => version.id === id)?.name ?? '—' : 'Без версии');
  const typeOf = (id: string): { name: string; color: string } | null => {
    const type = current?.types.find((item) => item.id === id);
    return type ? { name: type.name, color: type.color } : null;
  };

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const result = tasks.filter((task) => {
      if (normalized && !task.title.toLowerCase().includes(normalized) && !task.key.toLowerCase().includes(normalized)) return false;
      if (statusId && task.statusId !== statusId) return false;
      if (versionId && (versionId === 'none' ? task.versionId !== null : task.versionId !== versionId)) return false;
      return true;
    });
    result.sort((a, b) => {
      if (sort === 'title') return a.title.localeCompare(b.title, 'ru');
      if (sort === 'updated') return b.updatedAt - a.updatedAt;
      return a.number - b.number;
    });
    return result;
  }, [query, statusId, versionId, sort, tasks]);

  return (
    <div className={styles.page}>
      <div className={styles.toolbar}>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Поиск по названию или ключу…" />
        <select value={statusId} onChange={(event) => setStatusId(event.target.value)}>
          <option value="">Все колонки</option>
          {current?.statuses.map((status) => <option key={status.id} value={status.id}>{status.name}</option>)}
        </select>
        <select value={versionId} onChange={(event) => setVersionId(event.target.value)}>
          <option value="">Все версии</option>
          <option value="none">Без версии</option>
          {current?.versions.map((version) => <option key={version.id} value={version.id}>{version.name}</option>)}
        </select>
        <select value={sort} onChange={(event) => setSort(event.target.value as 'key' | 'title' | 'updated')}>
          <option value="key">По номеру</option>
          <option value="title">По названию</option>
          <option value="updated">По обновлению</option>
        </select>
        <Link className={styles.create} to={`/projects/${projectId}/tasks/new?return=list`}>＋ Новая задача</Link>
      </div>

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
