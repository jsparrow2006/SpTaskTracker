import { Link } from 'react-router-dom';
import { useProjectStore } from '../../stores/projectStore';
import { useTaskViewStore } from '../../stores/taskViewStore';
import { hasActiveFilters, type TaskViewMode } from '../../lib/taskFilters';
import { FilterBadge, type FilterBadgeOption } from './FilterBadge';
import { PresetsMenu } from './PresetsMenu';
import styles from './TaskToolbar.module.scss';

interface TaskToolbarProps {
  mode: TaskViewMode;
}

/**
 * Общая строка задач для доски и списка: переключение вида (Доска/Список),
 * поиск и минималистичные фильтры-бэйджи (колонка, исполнитель, версия)
 * с поиском по вариантам, пресеты фильтров и кнопка создания.
 * Фильтры живут в `taskViewStore` — общие для обоих видов и сохраняются
 * при перезагрузке страницы.
 */
export function TaskToolbar({ mode }: TaskToolbarProps): React.JSX.Element {
  const current = useProjectStore((state) => state.current);
  const filters = useTaskViewStore((state) => state.filters);
  const patch = useTaskViewStore((state) => state.patch);
  const reset = useTaskViewStore((state) => state.reset);
  const projectId = current?.project.id ?? '';

  const statusOptions: FilterBadgeOption[] = [
    { value: '', label: 'Все статусы' },
    ...(current?.statuses.map((status) => ({ value: status.id, label: status.name })) ?? []),
  ];
  const assigneeOptions: FilterBadgeOption[] = [
    { value: '', label: 'Все исполнители' },
    { value: 'none', label: 'Без исполнителя' },
    ...(current?.members.map((member) => ({ value: member.userId, label: `@${member.username}` })) ?? []),
  ];
  const versionOptions: FilterBadgeOption[] = [
    { value: '', label: 'Все версии' },
    { value: 'none', label: 'Без версии' },
    ...(current?.versions.map((version) => ({ value: version.id, label: version.name })) ?? []),
  ];
  const sortOptions: FilterBadgeOption[] = [
    { value: 'key', label: 'По номеру' },
    { value: 'title', label: 'По названию' },
    { value: 'updated', label: 'По обновлению' },
  ];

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

      <PresetsMenu />

      <FilterBadge
        className={styles.filter}
        label="Колонка"
        value={filters.statusId}
        options={statusOptions}
        searchable
        onChange={(statusId) => patch({ statusId })}
      />

      <FilterBadge
        className={styles.filter}
        label="Исполнитель"
        value={filters.assigneeId}
        options={assigneeOptions}
        searchable
        onChange={(assigneeId) => patch({ assigneeId })}
      />

      <FilterBadge
        className={styles.filter}
        label="Версия"
        value={filters.versionId}
        options={versionOptions}
        searchable
        onChange={(versionId) => patch({ versionId })}
      />

      {mode === 'list' ? (
        <FilterBadge
          className={styles.filter}
          label="Сортировка"
          value={filters.sort}
          options={sortOptions}
          onChange={(sort) => patch({ sort: sort as 'key' | 'title' | 'updated' })}
        />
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
