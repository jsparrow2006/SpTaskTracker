import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { DocumentListItemDto } from '@sptt/shared';
import { api, ApiError } from '../../lib/api';
import { toast } from '../../stores/toastStore';
import styles from './TaskDocuments.module.scss';

interface AttachedDocDto {
  id: string;
  number: number;
  key: string;
  title: string;
  version: number;
  attachedAt: number;
}

interface TaskDocumentsProps {
  projectId: string;
  taskId: string;
  canAttach: boolean;
}

/**
 * Блок «Документы» в задаче: прилинкованные статьи проекта со ссылками на их
 * страницы. Кнопка «+» у заголовка открывает панель мультивыбора с поиском по
 * названию/ключу — можно прилинковать несколько документов за раз; у строки —
 * открепление (право `doc.attach`).
 */
export function TaskDocuments({ projectId, taskId, canAttach }: TaskDocumentsProps): React.JSX.Element {
  const [attached, setAttached] = useState<AttachedDocDto[]>([]);
  const [available, setAvailable] = useState<DocumentListItemDto[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState(false);

  const load = async (): Promise<void> => {
    try {
      const [taskPayload, docsPayload] = await Promise.all([
        api.get<{ documents: AttachedDocDto[] }>(`/api/projects/${projectId}/tasks/${taskId}`),
        api.get<{ documents: DocumentListItemDto[] }>(`/api/projects/${projectId}/documents`),
      ]);
      setAttached(taskPayload.documents);
      setAvailable(docsPayload.documents);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось загрузить документы');
    }
  };

  useEffect(() => {
    setPickerOpen(false);
    setQuery('');
    setSelected(new Set());
    void load();
    // Блок перезагружается при открытии другой задачи.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, taskId]);

  /** Прилинковать выбранные документы по одному запросу на каждый. */
  const attachSelected = async (): Promise<void> => {
    if (selected.size === 0) return;
    setPending(true);
    try {
      for (const documentId of selected) {
        // eslint-disable-next-line no-await-in-loop
        await api.post(`/api/projects/${projectId}/tasks/${taskId}/documents`, { documentId });
      }
      toast.success(`Прилинковано документов: ${selected.size}`);
      setPickerOpen(false);
      setQuery('');
      setSelected(new Set());
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось прикрепить документ');
    } finally {
      setPending(false);
    }
  };

  const detach = async (documentId: string): Promise<void> => {
    setPending(true);
    try {
      await api.delete(`/api/projects/${projectId}/tasks/${taskId}/documents/${documentId}`);
      setAttached((current) => current.filter((item) => item.id !== documentId));
      toast.success('Документ откреплён');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось открепить документ');
    } finally {
      setPending(false);
    }
  };

  const toggle = (documentId: string): void => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(documentId)) next.delete(documentId);
      else next.add(documentId);
      return next;
    });
  };

  const attachable = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return available
      .filter((doc) => !attached.some((item) => item.id === doc.id))
      .filter(
        (doc) =>
          !needle ||
          doc.title.toLowerCase().includes(needle) ||
          doc.key.toLowerCase().includes(needle),
      )
      .sort((a, b) => a.number - b.number);
  }, [available, attached, query]);

  return (
    <section className={styles.section}>
      <div className={styles.head}>
        <h3>Документы {attached.length > 0 ? <span>· {attached.length}</span> : null}</h3>
        {canAttach && available.length > 0 ? (
          <button
            type="button"
            className={styles.add}
            title="Прилинковать документы"
            aria-label="Прилинковать документы"
            aria-expanded={pickerOpen}
            disabled={pending}
            onClick={() => setPickerOpen((open) => !open)}
          >
            +
          </button>
        ) : null}
      </div>

      {attached.length > 0 ? (
        <ul className={styles.list}>
          {attached.map((doc) => (
            <li key={doc.id}>
              <Link className={styles.docLink} to={`/projects/${projectId}/docs/${doc.id}`}>
                <span className={styles.docKey}>{doc.key}</span>
                <span className={styles.docTitle}>{doc.title}</span>
                <span className={styles.docVersion}>v{doc.version}</span>
              </Link>
              {canAttach ? (
                <button
                  type="button"
                  className={styles.detach}
                  title="Открепить"
                  aria-label={`Открепить ${doc.title}`}
                  disabled={pending}
                  onClick={() => void detach(doc.id)}
                >
                  ×
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.muted}>Документы не прилинкованы.</p>
      )}

      {pickerOpen ? (
        <div className={styles.picker}>
          <input
            className={styles.pickerSearch}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Поиск по названию или ключу…"
            aria-label="Поиск документа для прилинковки"
            autoFocus
          />
          <div className={styles.pickerList}>
            {attachable.map((doc) => (
              <label key={doc.id} className={styles.pickerRow}>
                <input
                  type="checkbox"
                  checked={selected.has(doc.id)}
                  onChange={() => toggle(doc.id)}
                />
                <span className={styles.docKey}>{doc.key}</span>
                <span className={styles.docTitle}>{doc.title}</span>
                <span className={styles.docVersion}>v{doc.version}</span>
              </label>
            ))}
            {attachable.length === 0 ? (
              <p className={styles.muted}>
                {query.trim() ? 'Ничего не найдено.' : 'Все документы проекта уже прилинкованы.'}
              </p>
            ) : null}
          </div>
          <div className={styles.pickerActions}>
            <button
              type="button"
              className={styles.pickerSubmit}
              disabled={pending || selected.size === 0}
              onClick={() => void attachSelected()}
            >
              {pending ? 'Прикрепление…' : `Прилинковать (${selected.size})`}
            </button>
            <button type="button" className={styles.pickerCancel} onClick={() => setPickerOpen(false)}>
              Отмена
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
