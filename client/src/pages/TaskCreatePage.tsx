import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useProjectStore } from '../stores/projectStore';
import { useAuthStore } from '../stores/authStore';
import { toast } from '../stores/toastStore';
import { MarkdownEditor } from '../components/md/MarkdownEditor';
import { AssigneeField } from '../components/task/AssigneeField';
import styles from './TaskCreatePage.module.scss';

/**
 * Отдельная полноэкранная страница создания задачи (и сабтаски — через
 * `?parent=`). После создания открывает задачу на доске: `/projects/:id/board?task=…`.
 */
export function TaskCreatePage(): React.JSX.Element {
  const current = useProjectStore((state) => state.current);
  const tasks = useProjectStore((state) => state.tasks);
  const loadTasks = useProjectStore((state) => state.loadTasks);
  const currentUser = useAuthStore((state) => state.user);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const projectId = current?.project.id ?? '';

  const parentId = searchParams.get('parent');
  const parent = parentId ? tasks.find((task) => task.id === parentId) : null;
  const backTo = searchParams.get('return') === 'list' ? 'list' : 'board';

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [statusId, setStatusId] = useState(searchParams.get('status') ?? current?.statuses[0]?.id ?? '');
  const [typeId, setTypeId] = useState(searchParams.get('type') ?? current?.types[0]?.id ?? '');
  const [versionId, setVersionId] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  const cancel = (): void => {
    void navigate(`/projects/${projectId}/${backTo}`);
  };

  const create = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setPending(true);
    setError(null);
    setFieldErrors({});
    try {
      const payload = await api.post<{ task: { id: string } }>(`/api/projects/${projectId}/tasks`, {
        title: title.trim(),
        descriptionMd: description || undefined,
        statusId: statusId || undefined,
        typeId: typeId || undefined,
        versionId: versionId || null,
        assigneeId: assigneeId || null,
        parentId: parentId || null,
      });
      toast.success('Задача создана');
      await loadTasks(projectId);
      navigate(`/projects/${projectId}/board?task=${payload.task.id}`);
    } catch (err) {
      if (err instanceof ApiError) {
        setFieldErrors(err.fields);
        setError(Object.keys(err.fields).length > 0 ? null : err.message);
      } else {
        setError('Не удалось создать задачу');
      }
    } finally {
      setPending(false);
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <Link to={`/projects/${projectId}/${backTo}`}>← Назад</Link>
          <h1>Новая задача</h1>
          <p>{current?.project.prefix} · проект «{current?.project.name}»</p>
        </div>
      </header>

      {parent ? (
        <p className={styles.parent}>
          Сабтаска к <strong>{parent.key} — {parent.title}</strong>
        </p>
      ) : null}

      {error ? <p className={styles.error} role="alert">{error}</p> : null}

      <form onSubmit={(event) => void create(event)} className={styles.form}>
        <label>
          <span>Название</span>
          <input
            value={title}
            className={fieldErrors.title ? styles.invalid : undefined}
            aria-invalid={fieldErrors.title ? true : undefined}
            onChange={(event) => {
              setTitle(event.target.value);
              setFieldErrors((prev) => {
                if (!('title' in prev)) return prev;
                const next = { ...prev };
                delete next.title;
                return next;
              });
            }}
            maxLength={200}
            autoFocus
            required
          />
          {fieldErrors.title ? <span className={styles.fieldError}>{fieldErrors.title}</span> : null}
        </label>

        <div className={styles.fieldLabel}>Описание (Markdown, необязательно)</div>
        <MarkdownEditor
          value={description}
          onChange={setDescription}
          rows={14}
          placeholder="Описание задачи в Markdown…"
        />

        <div className={styles.grid}>
          <label>
            <span>Колонка</span>
            <select value={statusId} onChange={(event) => setStatusId(event.target.value)}>
              {current?.statuses.map((status) => (
                <option key={status.id} value={status.id}>{status.name}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Тип</span>
            <select value={typeId} onChange={(event) => setTypeId(event.target.value)}>
              {current?.types.map((type) => (
                <option key={type.id} value={type.id}>{type.name}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Версия</span>
            <select value={versionId} onChange={(event) => setVersionId(event.target.value)}>
              <option value="">Без версии</option>
              {current?.versions.map((version) => (
                <option key={version.id} value={version.id}>{version.name}</option>
              ))}
            </select>
          </label>
          <div className={styles.assigneeField}>
            <span className={styles.fieldLabel}>Исполнитель</span>
            <AssigneeField
              value={assigneeId}
              onChange={setAssigneeId}
              members={current?.members ?? []}
              currentUserId={currentUser?.id ?? null}
            />
          </div>
        </div>

        <div className={styles.actions}>
          <button type="submit" className={styles.submit} disabled={pending}>
            {pending ? 'Создание…' : 'Создать задачу'}
          </button>
          <button type="button" className={styles.cancel} onClick={cancel}>
            Отмена
          </button>
        </div>
      </form>
    </div>
  );
}
