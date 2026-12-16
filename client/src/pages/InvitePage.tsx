import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useAuthStore } from '../stores/authStore';
import { toast } from '../stores/toastStore';
import { PasswordInput } from '../components/ui/PasswordInput';
import { FieldError } from '../components/ui/FieldError';
import styles from './InvitePage.module.scss';

interface InvitationInfo {
  projectName: string;
  projectPrefix: string;
  role: string;
  email: string;
  invitedBy: string | null;
  expiresAt: number;
}

export function InvitePage(): React.JSX.Element {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const checkSession = useAuthStore((state) => state.checkSession);

  const [info, setInfo] = useState<InvitationInfo | null>(null);
  /** Ошибка загрузки приглашения — заменяет страницу целиком. */
  const [loadError, setLoadError] = useState<string | null>(null);
  /** Ошибка отправки формы — показывается внутри карточки. */
  const [formError, setFormError] = useState<string | null>(null);
  /** Ошибки валидации по полям формы. */
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.get<{ invitation: InvitationInfo }>(`/api/invitations/${token}`)
      .then((payload) => {
        if (!cancelled) setInfo(payload.invitation);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err instanceof ApiError ? err.message : 'Приглашение не найдено');
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const register = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setPending(true);
    setFormError(null);
    setFieldErrors({});
    try {
      await api.post(`/api/invitations/${token}/register`, { email: info?.email, username, password });
      await checkSession();
      toast.success('Вы вступили в проект');
      navigate('/projects');
    } catch (err) {
      if (err instanceof ApiError) {
        setFieldErrors(err.fields);
        // Общее сообщение — только если сервер не привязал его к полям.
        setFormError(Object.keys(err.fields).length > 0 ? null : err.message);
      } else {
        setFormError('Не удалось зарегистрироваться');
      }
    } finally {
      setPending(false);
    }
  };

  const accept = async (): Promise<void> => {
    setPending(true);
    setFormError(null);
    setFieldErrors({});
    try {
      await api.post(`/api/invitations/${token}/accept`);
      await checkSession();
      toast.success('Вы вступили в проект');
      navigate('/projects');
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Не удалось принять приглашение');
    } finally {
      setPending(false);
    }
  };

  if (loadError) return <main className={styles.page}><div className={styles.card}><h1>Приглашение</h1><p className={styles.error}>{loadError}</p></div></main>;
  if (!info) return <main className={styles.page}><div className={styles.card}>Загрузка приглашения…</div></main>;

  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <span className={styles.badge}>{info.projectPrefix}</span>
        <h1>Вступить в «{info.projectName}»</h1>
        <p className={styles.text}>Приглашает {info.invitedBy ?? 'владелец проекта'} · роль: {info.role}</p>
        <p className={styles.text}>Email: <strong>{info.email}</strong></p>
        <FieldError message={fieldErrors.email} />

        {formError ? <p className={styles.error} role="alert">{formError}</p> : null}

        {status === 'authed' ? (
          <>
            <p className={styles.text}>Вы вошли как {user?.email}. Продолжить?</p>
            <button type="button" className={styles.primary} disabled={pending} onClick={() => void accept()}>
              {pending ? 'Принятие…' : 'Принять приглашение'}
            </button>
          </>
        ) : (
          <form className={styles.form} onSubmit={(event) => void register(event)}>
            <label>
              <span>Имя пользователя</span>
              <input
                value={username}
                className={fieldErrors.username ? styles.invalid : undefined}
                aria-invalid={fieldErrors.username ? true : undefined}
                onChange={(event) => {
                  setUsername(event.target.value);
                  setFieldErrors((current) => {
                    if (!('username' in current)) return current;
                    const next = { ...current };
                    delete next.username;
                    return next;
                  });
                }}
                required
                minLength={3}
                maxLength={24}
                pattern="[A-Za-z0-9._-]+"
                title="3–24 символа: буквы, цифры, точки, дефис и подчёркивание"
              />
              <FieldError message={fieldErrors.username} />
            </label>
            <PasswordInput
              label="Пароль"
              name="password"
              autoComplete="new-password"
              minLength={8}
              required
              error={fieldErrors.password}
              value={password}
              onChange={(value) => {
                setPassword(value);
                setFieldErrors((current) => {
                  if (!('password' in current)) return current;
                  const next = { ...current };
                  delete next.password;
                  return next;
                });
              }}
            />
            <button type="submit" className={styles.primary} disabled={pending}>
              {pending ? 'Создание…' : 'Создать аккаунт и вступить'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
