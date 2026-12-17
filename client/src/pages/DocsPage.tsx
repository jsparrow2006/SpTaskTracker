import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { DocumentDto, DocumentListItemDto, DocumentSectionDto } from '@sptt/shared';
import { api, ApiError } from '../lib/api';
import { selectCan, useProjectStore } from '../stores/projectStore';
import { toast } from '../stores/toastStore';
import { MarkdownEditor } from '../components/md/MarkdownEditor';
import { MarkdownView } from '../components/md/MarkdownView';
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

/** Раздел + его документы (или «Без раздела»). */
interface DocGroup {
  id: string | null;
  name: string;
  documents: DocumentListItemDto[];
}

/**
 * Список документации: разделы с документами внутри, поиск по названию и
 * ключу (`DOC-3`), ключ — у каждой строки. Разделы можно создавать,
 * переименовывать и удалять (документы при этом остаются «без раздела»).
 */
function DocList(): React.JSX.Element {
  const current = useProjectStore((state) => state.current);
  const canCreate = useProjectStore(selectCan('doc.create'));
  const canEdit = useProjectStore(selectCan('doc.edit'));
  const [documents, setDocuments] = useState<DocumentListItemDto[] | null>(null);
  const [sections, setSections] = useState<DocumentSectionDto[]>([]);
  const [query, setQuery] = useState('');
  const [creatingSection, setCreatingSection] = useState(false);
  const [sectionName, setSectionName] = useState('');
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const projectId = current?.project.id ?? '';

  const load = async (): Promise<void> => {
    try {
      const [docsPayload, sectionsPayload] = await Promise.all([
        api.get<{ documents: DocumentListItemDto[] }>(`/api/projects/${projectId}/documents`),
        api.get<{ sections: DocumentSectionDto[] }>(`/api/projects/${projectId}/document-sections`),
      ]);
      setDocuments(docsPayload.documents);
      setSections(sectionsPayload.sections);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Не удалось загрузить документы');
    }
  };

  useEffect(() => {
    void load();
    // Список загружается при открытии проекта.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const groups = useMemo<DocGroup[]>(() => {
    const needle = query.trim().toLowerCase();
    const matches = (document: DocumentListItemDto): boolean =>
      !needle ||
      document.title.toLowerCase().includes(needle) ||
      document.key.toLowerCase().includes(needle);
    const filtered = (documents ?? []).filter(matches).sort((a, b) => a.number - b.number);

    return [
      ...sections.map((section) => ({
        id: section.id,
        name: section.name,
        documents: filtered.filter((document) => document.sectionId === section.id),
      })),
      {
        id: null,
        name: 'Без раздела',
        documents: filtered.filter((document) => document.sectionId === null),
      },
    ];
  }, [documents, sections, query]);

  const createSection = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const name = sectionName.trim();
    if (!name) return;
    setPending(true);
    try {
      await api.post(`/api/projects/${projectId}/document-sections`, { name });
      setSectionName('');
      setCreatingSection(false);
      toast.success(`Раздел «${name}» создан`);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось создать раздел');
    } finally {
      setPending(false);
    }
  };

  const saveSectionName = async (sectionId: string): Promise<void> => {
    const name = editingName.trim();
    setEditingSectionId(null);
    if (!name) return;
    setPending(true);
    try {
      await api.patch(`/api/projects/${projectId}/document-sections/${sectionId}`, { name });
      toast.success('Раздел переименован');
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось переименовать раздел');
    } finally {
      setPending(false);
    }
  };

  const removeSection = async (section: DocumentSectionDto): Promise<void> => {
    if (!window.confirm(`Удалить раздел «${section.name}»? Документы останутся без раздела.`)) return;
    setPending(true);
    try {
      await api.delete(`/api/projects/${projectId}/document-sections/${section.id}`);
      toast.success('Раздел удалён');
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось удалить раздел');
    } finally {
      setPending(false);
    }
  };

  return (
    <div className={styles.listPage}>
      <header className={styles.listHeader}>
        <div>
          <h1>Документы</h1>
          <p>Markdown-статьи проекта, которые можно прикреплять к задачам.</p>
        </div>
        <div className={styles.headerActions}>
          {canCreate ? (
            <button type="button" className={styles.secondary} onClick={() => setCreatingSection((open) => !open)}>
              ＋ Раздел
            </button>
          ) : null}
          {canCreate ? (
            <Link className={styles.create} to="new">
              ＋ Новый документ
            </Link>
          ) : null}
        </div>
      </header>

      {creatingSection ? (
        <form className={styles.sectionForm} onSubmit={(event) => void createSection(event)}>
          <input
            value={sectionName}
            onChange={(event) => setSectionName(event.target.value)}
            placeholder="Название раздела"
            maxLength={100}
            autoFocus
          />
          <button type="submit" className={styles.primary} disabled={pending || !sectionName.trim()}>
            {pending ? 'Создание…' : 'Создать'}
          </button>
          <button type="button" className={styles.cancel} onClick={() => { setCreatingSection(false); setSectionName(''); }}>
            Отмена
          </button>
        </form>
      ) : null}

      <input
        className={styles.search}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Поиск по названию или ключу…"
        aria-label="Поиск по документации"
      />

      {error ? <p className={styles.error}>{error}</p> : null}

      <div className={styles.docGroups}>
        {groups.map((group) => {
          // Пустые разделы показываем без поиска — чтобы раздел было видно.
          if (group.documents.length === 0 && (query.trim() || group.id === null)) return null;
          return (
            <section key={group.id ?? 'none'} className={styles.group}>
              <header className={styles.groupHeader}>
                <h2>
                  {group.name}
                  <span className={styles.groupCount}>· {group.documents.length}</span>
                </h2>
                {group.id && canEdit && editingSectionId === group.id ? (
                  <form className={styles.renameForm} onSubmit={(event) => { event.preventDefault(); void saveSectionName(group.id!); }}>
                    <input
                      value={editingName}
                      onChange={(event) => setEditingName(event.target.value)}
                      maxLength={100}
                      autoFocus
                    />
                    <button type="submit" className={styles.primary} disabled={pending}>Сохранить</button>
                    <button type="button" className={styles.cancel} onClick={() => setEditingSectionId(null)}>Отмена</button>
                  </form>
                ) : null}
                {group.id ? (
                  <div className={styles.groupActions}>
                    {canCreate ? (
                      <Link
                        className={styles.groupAction}
                        to={`new?sectionId=${group.id}`}
                        title="Новый документ в разделе"
                      >
                        ＋ Документ
                      </Link>
                    ) : null}
                    {canEdit ? (
                      <button
                        type="button"
                        className={styles.groupAction}
                        title="Переименовать раздел"
                        onClick={() => { setEditingSectionId(group.id); setEditingName(group.name); }}
                      >
                        Переименовать
                      </button>
                    ) : null}
                    {canEdit ? (
                      <button
                        type="button"
                        className={`${styles.groupAction} ${styles.groupActionDanger}`}
                        title="Удалить раздел"
                        onClick={() => {
                          const section = sections.find((item) => item.id === group.id);
                          if (section) void removeSection(section);
                        }}
                      >
                        Удалить
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </header>

              <div className={styles.docList}>
                {group.documents.map((document) => (
                  <Link key={document.id} to={document.id} className={styles.docRow}>
                    <span className={styles.docRowKey}>{document.key}</span>
                    <span className={styles.docRowTitle}>{document.title}</span>
                    <span className={styles.docRowMeta}>
                      версия {document.version} · обновлён {new Date(document.updatedAt).toLocaleDateString('ru-RU')}
                    </span>
                    <span className={styles.docRowArrow} aria-hidden="true">→</span>
                  </Link>
                ))}
                {group.documents.length === 0 ? <div className={styles.empty}>В разделе пока нет документов.</div> : null}
              </div>
            </section>
          );
        })}
        {documents !== null && groups.every((group) => group.documents.length === 0) ? (
          <div className={styles.empty}>
            {query.trim() ? 'Ничего не найдено.' : 'Документов пока нет.'}
          </div>
        ) : null}
        {documents === null && !error ? <div className={styles.empty}>Загрузка…</div> : null}
      </div>
    </div>
  );
}

/**
 * Создание документа: сразу вся форма (название + раздел + Markdown-текст),
 * без промежуточного шага «введите название». Номер и ключ выдаются при
 * сохранении, после чего открывается созданный документ.
 */
function DocCreate(): React.JSX.Element {
  const current = useProjectStore((state) => state.current);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [sections, setSections] = useState<DocumentSectionDto[]>([]);
  const [title, setTitle] = useState('');
  const [sectionId, setSectionId] = useState<string>(searchParams.get('sectionId') ?? '');
  const [content, setContent] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const projectId = current?.project.id ?? '';

  useEffect(() => {
    api
      .get<{ sections: DocumentSectionDto[] }>(`/api/projects/${projectId}/document-sections`)
      .then((payload) => setSections(payload.sections))
      .catch(() => setSections([]));
  }, [projectId]);

  const create = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!title.trim()) return;
    setPending(true);
    setError(null);
    try {
      const payload = await api.post<{ document: DocumentDto }>(`/api/projects/${projectId}/documents`, {
        title: title.trim(),
        contentMd: content,
        sectionId: sectionId || null,
      });
      toast.success(`Документ ${payload.document.key} создан`);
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
          <span>Номер и ключ (например, DOC-7) будут назначены автоматически.</span>
        </div>
      </header>

      {error ? <p className={styles.error}>{error}</p> : null}

      <form className={styles.createForm} onSubmit={(event) => void create(event)}>
        <div className={styles.titleRow}>
          <input
            className={styles.titleInput}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Название документа"
            maxLength={200}
            autoFocus
            required
          />
          <select
            className={styles.sectionSelect}
            value={sectionId}
            onChange={(event) => setSectionId(event.target.value)}
            aria-label="Раздел документации"
          >
            <option value="">Без раздела</option>
            {sections.map((section) => (
              <option key={section.id} value={section.id}>{section.name}</option>
            ))}
          </select>
        </div>
        <MarkdownEditor
          value={content}
          onChange={setContent}
          rows={24}
          placeholder="Текст документа в Markdown…"
        />
        <div className={styles.createActions}>
          <button type="submit" className={styles.primary} disabled={pending}>
            {pending ? 'Создание…' : 'Создать'}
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
  const [sections, setSections] = useState<DocumentSectionDto[]>([]);
  const [title, setTitle] = useState('');
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [content, setContent] = useState('');
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const navigate = useNavigate();
  const { files, pending: filesPending, upload, detach } = useProjectFiles(projectId, { documentId: docId });

  const load = async (): Promise<void> => {
    try {
      const [docPayload, sectionsPayload] = await Promise.all([
        api.get<{ document: DocumentDto }>(`/api/projects/${projectId}/documents/${docId}`),
        api.get<{ sections: DocumentSectionDto[] }>(`/api/projects/${projectId}/document-sections`),
      ]);
      setDocument(docPayload.document);
      setTitle(docPayload.document.title);
      setSectionId(docPayload.document.sectionId);
      setContent(docPayload.document.contentMd);
      setSections(sectionsPayload.sections);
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
        sectionId,
        version: document.version,
      });
      setDocument(payload.document);
      setTitle(payload.document.title);
      setSectionId(payload.document.sectionId);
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
          <h1>
            <span className={styles.docKey}>{document.key}</span>
            {document.title}
          </h1>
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
          <div className={styles.titleRow}>
            <input
              className={styles.titleInput}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={200}
            />
            <select
              className={styles.sectionSelect}
              value={sectionId ?? ''}
              onChange={(event) => setSectionId(event.target.value || null)}
              aria-label="Раздел документации"
            >
              <option value="">Без раздела</option>
              {sections.map((section) => (
                <option key={section.id} value={section.id}>{section.name}</option>
              ))}
            </select>
          </div>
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
            <button type="button" className={styles.cancel} onClick={() => { setEditing(false); setTitle(document.title); setSectionId(document.sectionId); setContent(document.contentMd); }}>
              Отмена
            </button>
          </div>
        </div>
      ) : (
        <div className={styles.markdown}>
          <MarkdownView value={document.contentMd || '_Пустой документ._'} />
        </div>
      )}
    </article>
  );
}
