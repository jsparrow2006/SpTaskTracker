import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { TaskDto, TaskTypeDto } from '@sptt/shared';
import { api, ApiError } from '../lib/api';
import { matchesTaskFilters } from '../lib/taskFilters';
import { useProjectStore } from '../stores/projectStore';
import { useTaskViewStore } from '../stores/taskViewStore';
import { toast } from '../stores/toastStore';
import styles from './BoardPage.module.scss';

interface BoardProps {
  openTask: (taskId: string | null) => void;
}

function useTaskType(typeId: string): TaskTypeDto | undefined {
  return useProjectStore((state) => state.current?.types.find((type) => type.id === typeId));
}

/** Презентационная карточка: цветная левая кромка и чип типа. */
function TaskCardView({ task, dragging = false }: { task: TaskDto; dragging?: boolean }): React.JSX.Element {
  const type = useTaskType(task.typeId);
  const projectId = useProjectStore((state) => state.current?.project.id) ?? '';
  const prefix = useProjectStore((state) => state.current?.project.prefix) ?? '';

  return (
    <article
      className={`${styles.card} ${dragging ? styles.dragging : ''}`}
      style={type?.color ? { borderLeftColor: type.color, borderLeftWidth: 3, borderLeftStyle: 'solid' } : undefined}
    >
      <div className={styles.cardTop}>
        {/* Номер с префиксом — ссылка на отдельную страницу просмотра задачи. */}
        <Link
          className={styles.key}
          to={`/projects/${projectId}/tasks/${task.id}`}
          onClick={(event) => event.stopPropagation()}
        >
          {task.key}
        </Link>
        {task.versionId ? <span className={styles.version}>версия</span> : null}
      </div>
      <strong>{task.title}</strong>
      {task.parentId ? (
        <span className={styles.parent}>
          ↳{' '}
          <Link
            to={`/projects/${projectId}/tasks/${task.parentId}`}
            onClick={(event) => event.stopPropagation()}
          >
            {prefix}-{task.parentNumber}
          </Link>{' '}
          {task.parentTitle}
        </span>
      ) : null}
      <div className={styles.cardMeta}>
        {type ? (
          <span className={styles.typeChip} style={{ background: `${type.color}26`, color: type.color }}>
            {type.name}
          </span>
        ) : null}
        {task.subtaskCount > 0 ? <span>Сабтаски: {task.doneSubtaskCount}/{task.subtaskCount}</span> : null}
        {task.documentCount > 0 ? <span>Документы: {task.documentCount}</span> : null}
      </div>
    </article>
  );
}

function SortableTaskCard({ task, onOpen }: { task: TaskDto; onOpen: () => void }): React.JSX.Element {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id });
  const style = { transform: CSS.Transform.toString(transform), transition };

  // Клик и слушатели на обёртке: role="button" из attributes получает
  // и открытие по Enter, и перетаскивание.
  return (
    <div
      ref={setNodeRef}
      style={style}
      className={styles.sortable}
      {...attributes}
      aria-label={`${task.key} ${task.title}`}
      {...listeners}
      onClick={onOpen}
    >
      <TaskCardView task={task} dragging={isDragging} />
    </div>
  );
}

/** Колонка-приёмник: вся колонка — droppable, чтобы можно было бросать и в пустую колонку, и в отступ. */
function BoardColumn({
  statusId,
  statusName,
  tasks,
  onOpen,
}: {
  statusId: string;
  statusName: string;
  tasks: TaskDto[];
  onOpen: (taskId: string) => void;
}): React.JSX.Element {
  const { setNodeRef, isOver } = useDroppable({ id: statusId });

  return (
    <section ref={setNodeRef} className={`${styles.column} ${isOver ? styles.columnOver : ''}`}>
      <header className={styles.columnHeader}>
        <strong>{statusName}</strong>
        <span>{tasks.length}</span>
      </header>
      <SortableContext items={tasks.map((task) => task.id)} strategy={verticalListSortingStrategy}>
        <div className={styles.columnBody}>
          {tasks.map((task) => (
            <SortableTaskCard key={task.id} task={task} onOpen={() => onOpen(task.id)} />
          ))}
          {tasks.length === 0 ? <div className={styles.emptyColumn}>Перетащите задачу сюда</div> : null}
        </div>
      </SortableContext>
    </section>
  );
}

export function BoardPage({ openTask }: BoardProps): React.JSX.Element {
  const current = useProjectStore((state) => state.current);
  const tasks = useProjectStore((state) => state.tasks);
  const loadTasks = useProjectStore((state) => state.loadTasks);
  const filters = useTaskViewStore((state) => state.filters);
  const [activeId, setActiveId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Общие фильтры строки задач (колонка/исполнитель/версия/поиск).
  const filtered = useMemo(() => tasks.filter((task) => matchesTaskFilters(task, filters)), [tasks, filters]);

  const columns = useMemo(() => {
    const grouped = new Map<string, TaskDto[]>();
    for (const status of current?.statuses ?? []) grouped.set(status.id, []);
    for (const task of filtered) {
      if (!grouped.has(task.statusId)) grouped.set(task.statusId, []);
      grouped.get(task.statusId)?.push(task);
    }
    for (const items of grouped.values()) items.sort((a, b) => a.position - b.position);
    return grouped;
  }, [current?.statuses, filtered]);

  const projectId = current?.project.id ?? '';
  const refresh = async (): Promise<void> => {
    await loadTasks(projectId);
  };

  const activeTask = activeId ? tasks.find((task) => task.id === activeId) ?? null : null;

  /**
   * Один запрос на перенос — по завершении перетаскивания. Пока тянем,
   * ничего не отправляем: mid-drag рефреш ломал перетаскивание.
   * Цель — карточка (`over`) или сама колонка (пустая колонка/отступ).
   */
  const handleDragEnd = async (event: DragEndEvent): Promise<void> => {
    setActiveId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const activeId2 = String(active.id);
    const overId = String(over.id);
    const activeTask2 = tasks.find((task) => task.id === activeId2);
    if (!activeTask2) return;

    const overTask = tasks.find((task) => task.id === overId);
    const overColumn = current?.statuses.find((status) => status.id === overId);
    const targetStatus = overTask?.statusId ?? overColumn?.id;
    if (!targetStatus) return;

    // Индекс считаем по полной колонке (сервер вставляет по ней), а не по
    // отфильтрованной: фильтры меняют только то, что видно на доске.
    const column = tasks
      .filter((task) => task.statusId === targetStatus)
      .sort((a, b) => a.position - b.position);
    // Семантика сервера: сначала исключить активную, вставить по index.
    // Для карточки-цели — её индекс в колонке (как arrayMove), для колонки —
    // конец (или начало, если колонка пуста). Падение в отступ своей же
    // колонки — no-op, чтобы не прыгало в конец.
    let index: number;
    if (overTask) {
      index = column.findIndex((task) => task.id === overTask.id);
    } else if (targetStatus === activeTask2.statusId) {
      return;
    } else {
      index = column.length;
    }
    if (index < 0) index = column.length;

    try {
      await api.post(`/api/projects/${projectId}/tasks/${activeId2}/move`, { statusId: targetStatus, index });
      await refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось переместить задачу');
      await refresh();
    }
  };

  return (
    <div className={styles.page}>
      <DndContext
        sensors={sensors}
        onDragStart={(event: DragStartEvent) => setActiveId(String(event.active.id))}
        onDragEnd={(event) => void handleDragEnd(event)}
        onDragCancel={() => setActiveId(null)}
      >
        <div className={styles.board}>
          {current?.statuses.map((status) => (
            <BoardColumn
              key={status.id}
              statusId={status.id}
              statusName={status.name}
              tasks={columns.get(status.id) ?? []}
              onOpen={openTask}
            />
          ))}
        </div>
        <DragOverlay dropAnimation={null}>
          {activeTask ? (
            <div className={styles.overlayCard}>
              <TaskCardView task={activeTask} />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}
