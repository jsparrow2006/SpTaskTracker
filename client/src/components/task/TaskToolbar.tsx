import { Link } from 'react-router-dom';
import { useProjectStore } from '../../stores/projectStore';
import { useTaskViewStore } from '../../stores/taskViewStore';
import { hasActiveFilters, type TaskViewMode } from '../../lib/taskFilters';
import styles from './TaskToolbar.module.scss';

interface TaskToolbarProps {
  mode: TaskViewMode;
}

/**
 * Общая строка задач для доски и списка: переключение вида (Доска/Список),
 * фильтры (поиск, колонка, исполнитель, версия) и кнопка создания.
 * Фильтры живут в `taskViewStore` — общие для обоих видов и сохраняются
 * при перезагрузке страницы.
 */
export function TaskToolbar({ mode }: TaskToolbarProps): React.JSX.Element {
  const current = useProjectStore((state) => state.current);
  const filters = useTaskViewStore((state) => state.filters);
  const patch = useTaskViewStore((state) => state.patch);
  const reset = useTaskViewStore((state) => state.reset);
  const projectId = current?.project.id ?? '';

  return (
    <div className={styles.toolbar}>
      {/* Переключение вида: доска / список. */}
      <div className={styles.modes}>
        <Link
          className={mode === 'board' ? styles.modeActive : styles.mode}
          to={`/projects/${projectId}/board`}
        >
          Доска
        </Link>
        <Link
          className={mode === 'list' ? styles.modeActive : styles.mode}
          to={`/projects/${projectId}/list`}
        >
          Список
        </Link>
      </div>

      <input
        className={styles.search}
        value={filters.query}
        placeholder="Поиск по названию или ключу…"
        aria-label="Поиск по задачам"
        onChange={(event) => patch({ query: event.target.value })}
      />

      <select
        className={styles.select}
        value={filters.statusId}
        aria-label="Фильтр по колонке"
        onChange={(event) => patch({ statusId: event.target.value })}
      >
        <option value="">Все колонки</option>
        {current?.statuses.map((status) => (
          <option key={status.id} value={status.id}>{status.name}</option>
        ))}
      </select>

      <select
        className={styles.select}
        value={filters.assigneeId}
        aria-label="Фильтр по исполнителю"
        onChange={(event) => patch({ assigneeId: event.target.value })}
      >
        <option value="">Все исполнители</option>
        <option value="none">Без исполнителя</option>
        {current?.members.map((member) => (
          <option key={member.userId} value={member.userId}>@{member.username}</option>
        ))}
      </select>

      <select
        className={styles.select}
        value={filters.versionId}
        aria-label="Фильтр по версии"
        onChange={(event) => patch({ versionId: event.target.value })}
      >
        <option value="">Все версии</option>
        <option value="none">Без версии</option>
        {current?.versions.map((version) => (
          <option key={version.id} value={version.id}>{version.name}</option>
        ))}
      </select>

      {mode === 'list' ? (
        <select
          className={styles.select}
          value={filters.sort}
          aria-label="Сортировка"
          onChange={(event) => patch({ sort: event.target.value as 'key' | 'title' | 'updated' })}
        >
          <option value="key">По номеру</option>
          <option value="title">По названию</option>
          <option value="updated">По обновлению</option>
        </select>
      ) : null}

      {hasActiveFilters(filters) ? (
        <button type="button" className={styles.reset} onClick={reset}>
          Сбросить
        </button>
      ) : null}

      <Link
        className={styles.create}
        to={`/projects/${projectId}/tasks/new${mode === 'list' ? '?return=list' : ''}`}
      >
        ＋ Создать задачу
      </Link>
    </div>
  );
}
