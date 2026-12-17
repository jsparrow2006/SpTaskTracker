import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';
import { api, ApiError } from '../../lib/api';
import { useAuthStore } from '../../stores/authStore';
import { toast } from '../../stores/toastStore';
import styles from './TaskComments.module.scss';

interface CommentDto {
  id: string;
  taskId: string;
  authorId: string;
  authorUsername: string;
  bodyMd: string;
  createdAt: number;
  updatedAt: number;
}

interface TaskCommentsProps {
  projectId: string;
  taskId: string;
  /** Право комментировать: `task.edit` (у `viewer` его нет). */
  canComment: boolean;
  /** Право править/удалять чужие комментарии: `owner`/`admin`. */
  isModerator: boolean;
}

/**
 * Блок комментариев к задаче: список с Markdown-рендером, форма отправки,
 * редактирование и удаление своих комментариев (модераторы — любых).
 */
export function TaskComments({ projectId, taskId, canComment, isModerator }: TaskCommentsProps): React.JSX.Element {
  const currentUser = useAuthStore((state) => state.user);
  const [comments, setComments] = useState<CommentDto[]>([]);
  const [addCommentIsOpen, setAddCommentIstOpen] = useState<boolean>(false);
  const [text, setText] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ comments: CommentDto[] }>(`/api/projects/${projectId}/tasks/${taskId}/comments`)
      .then((payload) => {
        if (!cancelled) setComments(payload.comments);
      })
      .catch((err: unknown) => {
        if (!cancelled) toast.error(err instanceof ApiError ? err.message : 'Не удалось загрузить комментарии');
      });
    setComments([]);
    setText('');
    setEditingId(null);
    return () => {
      cancelled = true;
    };
  }, [projectId, taskId]);

  const add = async (): Promise<void> => {
    if (!text.trim()) return;
    setPending(true);
    try {
      const payload = await api.post<{ comment: CommentDto }>(
        `/api/projects/${projectId}/tasks/${taskId}/comments`,
        { bodyMd: text.trim() },
      );
      setComments((current) => [...current, payload.comment]);
      setText('');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось отправить комментарий');
    } finally {
      setPending(false);
      setAddCommentIstOpen(false);
    }
  };

  const saveEdit = async (commentId: string): Promise<void> => {
    if (!editingText.trim()) return;
    setPending(true);
    try {
      const payload = await api.patch<{ comment: CommentDto }>(
        `/api/projects/${projectId}/tasks/${taskId}/comments/${commentId}`,
        { bodyMd: editingText.trim() },
      );
      setComments((current) => current.map((item) => (item.id === commentId ? payload.comment : item)));
      setEditingId(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось изменить комментарий');
    } finally {
      setPending(false);
    }
  };

  const remove = async (commentId: string): Promise<void> => {
    if (!window.confirm('Удалить комментарий?')) return;
    setPending(true);
    try {
      await api.delete(`/api/projects/${projectId}/tasks/${taskId}/comments/${commentId}`);
      setComments((current) => current.filter((item) => item.id !== commentId));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось удалить комментарий');
    } finally {
      setPending(false);
    }
  };

  const canManage = (comment: CommentDto): boolean =>
    comment.authorId === currentUser?.id || isModerator;

  const formatDate = (timestamp: number): string => new Date(timestamp).toLocaleString('ru-RU');

  return (
    <section className={styles.comments}>
        <div className={styles.head}>
            <h3>Комментарии { comments.length > 0 ? <span>· {comments.length}</span> : null }</h3>
            {canComment && (
                <button
                    type="button"
                    className={styles.add}
                    title="Прилинковать документы"
                    aria-label="Прилинковать документы"
                    disabled={pending}
                    onClick={() => setAddCommentIstOpen((open) => !open)}
                >
                    {addCommentIsOpen ? '×' : '+'}
                </button>
            )}
        </div>

        {!canComment && <p className={styles.muted}>Вы не можете оставлять комментарии.</p>}

        {canComment && addCommentIsOpen && (
              <div className={styles.form}>
              <textarea
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  rows={3}
                  placeholder="Комментарий (Markdown поддерживается)…"
              />
                    <button type="button" disabled={pending || !text.trim()} onClick={() => void add()}>
                        {pending ? 'Отправка…' : 'Отправить'}
                    </button>
                </div>
            )}

      {comments.length > 0 ? (
        <ul className={styles.list}>
          {comments.map((comment) => (
            <li key={comment.id} className={styles.comment}>
              <div className={styles.commentHeader}>
                <strong>@{comment.authorUsername}</strong>
                <time dateTime={new Date(comment.createdAt).toISOString()}>{formatDate(comment.createdAt)}</time>
                {comment.updatedAt > comment.createdAt ? <span className={styles.edited}>изменён</span> : null}
                {canManage(comment) && editingId !== comment.id ? (
                  <span className={styles.actions}>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(comment.id);
                        setEditingText(comment.bodyMd);
                      }}
                    >
                      Править
                    </button>
                    <button type="button" className={styles.danger} onClick={() => void remove(comment.id)}>
                      Удалить
                    </button>
                  </span>
                ) : null}
              </div>

              {editingId === comment.id ? (
                <div className={styles.editForm}>
                  <textarea
                    value={editingText}
                    onChange={(event) => setEditingText(event.target.value)}
                    rows={4}
                    autoFocus
                  />
                  <div className={styles.editActions}>
                    <button type="button" disabled={pending} onClick={() => void saveEdit(comment.id)}>
                      Сохранить
                    </button>
                    <button type="button" onClick={() => setEditingId(null)}>
                      Отмена
                    </button>
                  </div>
                </div>
              ) : (
                <div className={styles.body}>
                  <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
                    {comment.bodyMd}
                  </ReactMarkdown>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.muted}>Комментариев пока нет.</p>
      )}
    </section>
  );
}
