import { useState, type FormEvent } from 'react';
import type { TaskDto } from '@sptt/shared';
import { api, ApiError } from '../../lib/api';
import { selectCan, useProjectStore } from '../../stores/projectStore';
import { useAuthStore } from '../../stores/authStore';
import { toast } from '../../stores/toastStore';
import { MarkdownEditor } from '../md/MarkdownEditor';
import { AssigneeField } from './AssigneeField';
import styles from './SubtaskCreate.module.scss';

interface SubtaskCreateProps {
  parent: TaskDto;
  projectId: string;
  onCreated: () => Promise<void> | void;
  onCancel: () => void;
}

/**
 * Полная форма создания сабтаски (кнопка «+» у заголовка «Сабтаски»):
 * название, описание Markdown, колонка, тип, версия и исполнитель —
 * всё заполняется сразу, без отдельной страницы.
 */
export function SubtaskCreate({ parent, projectId, onCreated, onCancel }: SubtaskCreateProps): React.JSX.Element {
  const current = useProjectStore((state) => state.current);
  const canEdit = useProjectStore(selectCan('task.edit'));
  const currentUser = useAuthStore((state) => state.user);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [statusId, setStatusId] = useState(parent.statusId);
  const [typeId, setTypeId] = useState(parent.typeId);
  const [versionId, setVersionId] = useState(parent.versionId ?? '');
  const [assigneeId, setAssigneeId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  const create = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!canEdit) return;
    setPending(true);
    setError(null);
    setFieldErrors({});
    try {
      await api.post(`/api/projects/${projectId}/tasks`, {
        title: title.trim(),
        descriptionMd: description || undefined,
        statusId,
        typeId,
        versionId: versionId || null,
        assigneeId: assigneeId || null,
        parentId: parent.id,
      });
      toast.success('Сабтаска создана');
      setTitle('');
      setDescription('');
      await onCreated();
      onCancel();
    } catch (err) {
      if (err instanceof ApiError) {
        setFieldErrors(err.fields);
        setError(Object.keys(err.fields).length > 0 ? null : err.message);
      } else {
        setError('Не удалось создать сабтаску');
      }
    } finally {
      setPending(false);
    }
  };

  return (
    <form className={styles.form} onSubmit={(event) => void create(event)}>
      <div className={styles.head}>
        <strong>Новая сабтаска к {parent.key}</strong>
        <button type="button" className={styles.close} aria-label="Отмена" onClick={onCancel}>
          ×
        </button>
      </div>

      {error ? <p className={styles.error} role="alert">{error}</p> : null}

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
        rows={6}
        placeholder="Описание сабтаски в Markdown…"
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
        <button type="submit" className={styles.submit} disabled={pending || !canEdit}>
          {pending ? 'Создание…' : 'Создать сабтаску'}
        </button>
        <button type="button" className={styles.cancel} onClick={onCancel}>
          Отмена
        </button>
      </div>
    </form>
  );
}
