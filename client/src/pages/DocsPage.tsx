import { useEffect, useState, type FormEvent } from 'react';
import { Link, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';
import type { DocumentDto, DocumentListItemDto } from '@sptt/shared';
import { api, ApiError } from '../lib/api';
import { selectCan, useProjectStore } from '../stores/projectStore';
import { toast } from '../stores/toastStore';
import { MarkdownEditor } from '../components/md/MarkdownEditor';
import { FileBlock } from '../components/files/FileBlock';
import { useProjectFiles } from '../lib/useProjectFiles';
import styles from './DocsPage.module.scss';

/** Маршруты: список (`index`), создание (`new`), просмотр/правка (`:docId`). */
export function DocsPage(): React.JSX.Element {
  return (
    <div className={styles.page}>
      <Routes>
        <Route index element={<DocList />} />
        <Route path="new" element={<DocCreate />} />
        <Route path=":docId" element={<DocView />} />
      </Routes>
    </div>
  );
}

/** Список документов — вертикальный ряд строк, а не сетка карточек. */
function DocList(): React.JSX.Element {
  const current = useProjectStore((state) => state.current);
  const canCreate = useProjectStore(selectCan('doc.create'));
  const [documents, setDocuments] = useState<DocumentListItemDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const projectId = current?.project.id ?? '';

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ documents: DocumentListItemDto[] }>(`/api/projects/${projectId}/documents`)
      .then((payload) => {
        if (!cancelled) setDocuments(payload.documents);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : 'Не удалось загрузить документы');
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  return (
    <div className={styles.listPage}>
      <header className={styles.listHeader}>
        <div>
          <h1>Документы</h1>
          <p>Markdown-статьи проекта, которые можно прикреплять к задачам.</p>
        </div>
        {canCreate ? (
          <Link className={styles.create} to="new">
            ＋ Новый документ
          </Link>
        ) : null}
      </header>

      {error ? <p className={styles.error}>{error}</p> : null}

      <div className={styles.docList}>
        {documents?.map((document) => (
          <Link key={document.id} to={document.id} className={styles.docRow}>
            <span className={styles.docRowTitle}>{document.title}</span>
            <span className={styles.docRowMeta}>
              версия {document.version} · обновлён {new Date(document.updatedAt).toLocaleDateString('ru-RU')}
            </span>
            <span className={styles.docRowArrow} aria-hidden="true">→</span>
          </Link>
        ))}
        {documents?.length === 0 ? <div className={styles.empty}>Документов пока нет.</div> : null}
        {documents === null && !error ? <div className={styles.empty}>Загрузка…</div> : null}
      </div>
    </div>
  );
}

/** Отдельная страница создания документа. */
function DocCreate(): React.JSX.Element {
  const current = useProjectStore((state) => state.current);
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const projectId = current?.project.id ?? '';

  const create = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!title.trim()) return;
    setPending(true);
    setError(null);
    try {
      const payload = await api.post<{ document: DocumentDto }>(`/api/projects/${projectId}/documents`, { title: title.trim() });
      navigate(`../${payload.document.id}`, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Не удалось создать документ');
    } finally {
      setPending(false);
    }
  };

  return (
    <div className={styles.docPage}>
      <header className={styles.docHeader}>
        <div>
          <Link to="..">← Все документы</Link>
          <h1>Новый документ</h1>
        </div>
      </header>

      {error ? <p className={styles.error}>{error}</p> : null}

      <form className={styles.createForm} onSubmit={(event) => void create(event)}>
        <label>
          <span>Название</span>
          <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} autoFocus required />
        </label>
        <div className={styles.createActions}>
          <button type="submit" className={styles.primary} disabled={pending}>
            {pending ? 'Создание…' : 'Создать и открыть'}
          </button>
          <Link className={styles.cancel} to="..">Отмена</Link>
        </div>
      </form>
    </div>
  );
}

function DocView(): React.JSX.Element {
  const { docId = '' } = useParams();
  const current = useProjectStore((state) => state.current);
  const canEdit = useProjectStore(selectCan('doc.edit'));
  const canDelete = useProjectStore(selectCan('doc.delete'));
  const projectId = current?.project.id ?? '';
  const [document, setDocument] = useState<DocumentDto | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const navigate = useNavigate();
  const { files, pending: filesPending, upload, detach } = useProjectFiles(projectId, { documentId: docId });

  const load = async (): Promise<void> => {
    try {
      const payload = await api.get<{ document: DocumentDto }>(`/api/projects/${projectId}/documents/${docId}`);
      setDocument(payload.document);
      setTitle(payload.document.title);
      setContent(payload.document.contentMd);
      setEditing(false);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Не удалось загрузить документ');
    }
  };

  useEffect(() => {
    void load();
    // Документ загружается при открытии; realtime в MVP нет.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, docId]);

  const save = async (): Promise<void> => {
    if (!document) return;
    setPending(true);
    setError(null);
    try {
      const payload = await api.put<{ document: DocumentDto }>(`/api/projects/${projectId}/documents/${docId}`, {
        title,
        contentMd: content,
        version: document.version,
      });
      setDocument(payload.document);
      setTitle(payload.document.title);
      setContent(payload.document.contentMd);
      setEditing(false);
      toast.success('Документ сохранён');
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError('Документ изменён другим участником. Откройте документ заново, чтобы загрузить актуальную версию.');
      } else {
        setError(err instanceof ApiError ? err.message : 'Не удалось сохранить документ');
      }
    } finally {
      setPending(false);
    }
  };

  const remove = async (): Promise<void> => {
    if (!window.confirm('Удалить документ? Связи с задачами будут удалены.')) return;
    try {
      await api.delete(`/api/projects/${projectId}/documents/${docId}`);
      toast.success('Документ удалён');
      navigate('..');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось удалить документ');
    }
  };

  if (!document) return <div className={styles.loading}>{error ?? 'Загрузка…'}</div>;

  return (
    <article className={styles.docPage}>
      <header className={styles.docHeader}>
        <div>
          <Link to="..">← Все документы</Link>
          <h1>{document.title}</h1>
          <span>версия {document.version}</span>
        </div>
        <div className={styles.actions}>
          {canEdit && !editing ? (
            <button type="button" className={styles.primary} onClick={() => setEditing(true)}>
              Редактировать
            </button>
          ) : null}
          {canDelete ? (
            <button type="button" className={styles.danger} onClick={() => void remove()}>
              Удалить
            </button>
          ) : null}
        </div>
      </header>

      {error ? <p className={styles.error}>{error}</p> : null}

        <FileBlock
            files={files}
            pending={filesPending}
            canUpload={canEdit}
            target={{ documentId: docId }}
            onUpload={(list) => void upload(list)}
            onDetach={(fileId) => void detach(fileId)}
        />

      {editing ? (
        <div className={styles.editor}>
          <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} />
          <MarkdownEditor
            value={content}
            onChange={setContent}
            rows={24}
            placeholder="Текст документа в Markdown…"
          />
          <div className={styles.createActions}>
            <button type="button" className={styles.primary} disabled={pending} onClick={() => void save()}>
              {pending ? 'Сохранение…' : 'Сохранить'}
            </button>
            <button type="button" className={styles.cancel} onClick={() => { setEditing(false); setTitle(document.title); setContent(document.contentMd); }}>
              Отмена
            </button>
          </div>
        </div>
      ) : (
        <div className={styles.markdown}>
          <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
            {document.contentMd || '_Пустой документ._'}
          </ReactMarkdown>
        </div>
      )}
    </article>
  );
}
