import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';
import type { TaskDto } from '@sptt/shared';
import { api, ApiError } from '../../lib/api';
import { selectCan, useProjectStore } from '../../stores/projectStore';
import { useAuthStore } from '../../stores/authStore';
import { toast } from '../../stores/toastStore';
import { MarkdownEditor } from '../md/MarkdownEditor';
import { AssigneeField } from './AssigneeField';
import { TaskDocuments } from './TaskDocuments';
import { TaskComments } from './TaskComments';
import { SubtaskCreate } from './SubtaskCreate';
import { ImageGallery } from '../files/ImageGallery';
import { FileBlock } from '../files/FileBlock';
import { useProjectFiles } from '../../lib/useProjectFiles';
import styles from './TaskDetail.module.scss';

interface TaskDetailProps {
  taskId: string;
  onClose: () => void;
  /** Переключить дровер на другую задачу (сабтаска). */
  onOpenTask: (taskId: string) => void;
  /**
   * `drawer` — плавающий дровер поверх доски/списка (по умолчанию),
   * `page` — контент отдельной страницы просмотра `/tasks/:taskId`.
   */
  variant?: 'drawer' | 'page';
}

/**
 * Единый просмотр задачи для доски, списка и отдельной страницы:
 * изначально режим просмотра, кнопка «Редактировать» переключает форму.
 */
export function TaskDetail({
  taskId,
  onClose,
  onOpenTask,
  variant = 'drawer',
}: TaskDetailProps): React.JSX.Element {
  const current = useProjectStore((state) => state.current);
  const tasks = useProjectStore((state) => state.tasks);
  const loadTasks = useProjectStore((state) => state.loadTasks);
  const canEdit = useProjectStore(selectCan('task.edit'));
  const canAttach = useProjectStore(selectCan('doc.attach'));
  const currentUser = useAuthStore((state) => state.user);
  const isModerator = current?.role === 'owner' || current?.role === 'admin';

  const [task, setTask] = useState<TaskDto | null>(null);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [statusId, setStatusId] = useState('');
  const [typeId, setTypeId] = useState('');
  const [versionId, setVersionId] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [creatingSubtask, setCreatingSubtask] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const projectId = current?.project.id ?? '';

  const { files, pending: filesPending, upload, detach } = useProjectFiles(projectId, { taskId });

  const subtasks = tasks.filter((item) => item.parentId === taskId);

  const load = async (): Promise<void> => {
    try {
      const payload = await api.get<{ task: TaskDto }>(`/api/projects/${projectId}/tasks/${taskId}`);
      setTask(payload.task);
      setTitle(payload.task.title);
      setDescription(payload.task.descriptionMd);
      setStatusId(payload.task.statusId);
      setTypeId(payload.task.typeId);
      setVersionId(payload.task.versionId ?? '');
      setAssigneeId(payload.task.assigneeId ?? '');
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Не удалось загрузить задачу');
    }
  };

  useEffect(() => {
    setEditing(false);
    setTask(null);
    setCreatingSubtask(false);
    void load();
    // Дровер загружается при открытии задачи; realtime в MVP нет.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId]);

  const save = async (): Promise<void> => {
    if (!task) return;
    setPending(true);
    setError(null);
    try {
      await api.patch(`/api/projects/${projectId}/tasks/${task.id}`, {
        title,
        descriptionMd: description,
        statusId,
        typeId,
        versionId: versionId || null,
        assigneeId: assigneeId || null,
      });
      toast.success('Задача сохранена');
      setEditing(false);
      await loadTasks(projectId);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Не удалось сохранить задачу');
    } finally {
      setPending(false);
    }
  };

  const typeName = (id: string): string => current?.types.find((item) => item.id === id)?.name ?? '—';
  const typeColor = (id: string): string | undefined => current?.types.find((item) => item.id === id)?.color;
  const statusName = (id: string): string => current?.statuses.find((item) => item.id === id)?.name ?? '—';
  const versionName = (id: string | null): string => (id ? current?.versions.find((item) => item.id === id)?.name ?? '—' : 'Без версии');

  return (
    <aside
      className={variant === 'page' ? `${styles.drawer} ${styles.page}` : styles.drawer}
      aria-label="Задача"
    >
      <header className={styles.header}>
        <span className={styles.key}>{task?.key ?? 'Задача'}</span>
        <div className={styles.headerActions}>
          {task && canEdit && !editing ? (
            <button type="button" className={styles.edit} onClick={() => setEditing(true)}>
              Редактировать
            </button>
          ) : null}
          <button type="button" className={styles.close} onClick={onClose} aria-label="Закрыть">
            ×
          </button>
        </div>
      </header>

        {editing && (
            <div className={styles.editActions}>
                <button type="button" className={styles.cancel} onClick={() => setEditing(false)}>
                    Отмена
                </button>
                <button type="button" className={styles.save} disabled={pending} onClick={() => void save()}>
                    {pending ? 'Сохранение…' : 'Сохранить'}
                </button>
            </div>
        )}

      {error ? <p className={styles.error}>{error}</p> : null}

      <div className={styles.body}>
        {!task ? (
          <>Загрузка…</>
        ) : editing ? (
          <>
          <label>
            Название
            <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} />
          </label>
          <div className={styles.fieldLabel}>Описание (Markdown)</div>
          <MarkdownEditor
            value={description}
            onChange={setDescription}
            rows={8}
            placeholder="Описание задачи в Markdown…"
          />
          <label>
            Статус
            <select value={statusId} onChange={(event) => setStatusId(event.target.value)}>
              {current?.statuses.map((status) => (
                <option key={status.id} value={status.id}>{status.name}</option>
              ))}
            </select>
          </label>
          <label>
            Тип
            <select value={typeId} onChange={(event) => setTypeId(event.target.value)}>
              {current?.types.map((type) => (
                <option key={type.id} value={type.id}>{type.name}</option>
              ))}
            </select>
          </label>
          <label>
            Версия
            <select value={versionId} onChange={(event) => setVersionId(event.target.value)}>
              <option value="">Без версии</option>
              {current?.versions.map((version) => (
                <option key={version.id} value={version.id}>{version.name}</option>
              ))}
            </select>
          </label>
          <div className={styles.fieldLabel}>Исполнитель</div>
          <AssigneeField
            value={assigneeId}
            onChange={setAssigneeId}
            members={current?.members ?? []}
            currentUserId={currentUser?.id ?? null}
          />
        </>
        ) : (
          <>
          <h2 className={styles.title}>{task.title}</h2>

          <div className={styles.chips}>
            <span className={styles.chip} style={typeColor(task.typeId) ? { background: `${typeColor(task.typeId)}26`, color: typeColor(task.typeId) } : undefined}>
              {typeName(task.typeId)}
            </span>
            <span className={styles.chip}>{statusName(task.statusId)}</span>
            <span className={styles.chip}>{versionName(task.versionId)}</span>
            {task.assigneeUsername ? <span className={styles.chip}>@{task.assigneeUsername}</span> : null}
          </div>

          {task.parentId ? (
            <Link className={styles.parent} to={`/projects/${projectId}/tasks/${task.parentId}`}>
              ↳ {current?.project.prefix}-{task.parentNumber} {task.parentTitle}
            </Link>
          ) : null}

          <section className={styles.section}>
            <h3>Описание</h3>
            {task.descriptionMd ? (
              <div className={styles.markdown}>
                <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
                  {task.descriptionMd}
                </ReactMarkdown>
              </div>
            ) : (
              <p className={styles.muted}>Описание отсутствует.</p>
            )}
          </section>
        </>
        )}

        {/* Общие секции — видны и в просмотре, и в форме редактирования. */}
        {task && (
          <>
          {/* Превью всех картинок задачи (из описания и блока «Файлы»). */}
          <ImageGallery images={files.filter((file) => file.mime.startsWith('image/'))} />

          {/* Картинки не дублируем в списке — их показывает галерея выше. */}
          <FileBlock
            files={files}
            pending={filesPending}
            canUpload={canEdit}
            target={{ taskId }}
            hideImages
            onUpload={(list) => void upload(list)}
            onDetach={(fileId) => void detach(fileId)}
          />

          <section className={styles.section}>
            <div className={styles.sectionHead}>
              <h3>
                Сабтаски
                {task.subtaskCount > 0 ? <span className={styles.muted}> · {task.doneSubtaskCount}/{task.subtaskCount}</span> : null}
              </h3>
              {canEdit ? (
                <button
                  type="button"
                  className={styles.sectionAdd}
                  title="Добавить сабтаску"
                  aria-label="Добавить сабтаску"
                  aria-expanded={creatingSubtask}
                  onClick={() => setCreatingSubtask((open) => !open)}
                >
                  +
                </button>
              ) : null}
            </div>
            {creatingSubtask ? (
              <SubtaskCreate
                parent={task}
                projectId={projectId}
                onCreated={async () => {
                  await loadTasks(projectId);
                  await load();
                }}
                onCancel={() => setCreatingSubtask(false)}
              />
            ) : null}
            {subtasks.length > 0 ? (
              <ul className={styles.subtaskList}>
                {subtasks.map((subtask) => (
                  <li key={subtask.id}>
                    <button type="button" className={styles.subtaskLink} onClick={() => onOpenTask(subtask.id)}>
                      <span className={styles.subtaskKey}>{subtask.key}</span>
                      <span className={styles.subtaskTitle}>{subtask.title}</span>
                      <span className={styles.subtaskStatus}>{statusName(subtask.statusId)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.muted}>Сабтасок нет.</p>
            )}
          </section>

          <TaskDocuments projectId={projectId} taskId={taskId} canAttach={canEdit && canAttach} />

          <TaskComments
            projectId={projectId}
            taskId={taskId}
            canComment={canEdit}
            isModerator={isModerator}
          />

          {!editing ? (
            <p className={styles.meta}>
              Обновлено {new Date(task.updatedAt).toLocaleString('ru-RU')}
            </p>
          ) : null}
          </>
        )}
      </div>
    </aside>
  );
}
