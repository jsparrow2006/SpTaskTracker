import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useAuthStore } from '../stores/authStore';
import { toast } from '../stores/toastStore';
import { PasswordInput } from '../components/ui/PasswordInput';
import { FieldError } from '../components/ui/FieldError';
import styles from './InvitePage.module.scss';

interface ProjectInvitationInfo {
  kind: 'project';
  projectName: string;
  projectPrefix: string;
  role: string;
  email: string;
  invitedBy: string | null;
  expiresAt: number;
}

interface AppInvitationInfo {
  kind: 'app';
  email: string;
  invitedBy: string | null;
  expiresAt: number;
}

type InvitationInfo = ProjectInvitationInfo | AppInvitationInfo;

/**
 * Страница приглашения `/invite/<token>` — оба вида: в проект
 * (`/api/invitations/:token`) и в приложение (`/api/app-invitations/:token`).
 */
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
    const load = async (): Promise<void> => {
      try {
        // Сначала ищем проектное приглашение, затем — в приложение.
        try {
          const payload = await api.get<{ invitation: Omit<ProjectInvitationInfo, 'kind'> }>(
            `/api/invitations/${token}`,
          );
          if (!cancelled) setInfo({ ...payload.invitation, kind: 'project' });
          return;
        } catch (err) {
          if (!(err instanceof ApiError) || err.status !== 404) throw err;
        }
        const payload = await api.get<{ invitation: Omit<AppInvitationInfo, 'kind'> }>(
          `/api/app-invitations/${token}`,
        );
        if (!cancelled) setInfo({ ...payload.invitation, kind: 'app' });
      } catch (err) {
        if (!cancelled) setLoadError(err instanceof ApiError ? err.message : 'Приглашение не найдено');
      }
    };
    void load();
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
      const path =
        info?.kind === 'app'
          ? `/api/app-invitations/${token}/register`
          : `/api/invitations/${token}/register`;
      await api.post(path, { email: info?.email, username, password });
      await checkSession();
      toast.success(info?.kind === 'app' ? 'Аккаунт создан' : 'Вы вступили в проект');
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

  // Инвайт в приложение: аккаунт создаётся без проекта, принятия «вступить» нет.
  const isApp = info.kind === 'app';

  return (
    <main className={styles.page}>
      <div className={styles.card}>
        {isApp ? null : <span className={styles.badge}>{(info as ProjectInvitationInfo).projectPrefix}</span>}
        <h1>
          {isApp
            ? 'Приглашение в SpTaskTracker'
            : `Вступить в «${(info as ProjectInvitationInfo).projectName}»`}
        </h1>
        <p className={styles.text}>
          {isApp ? 'Приглашает ' : 'Приглашает '}
          {info.invitedBy ?? 'администратор'}
          {isApp ? '' : ` · роль: ${(info as ProjectInvitationInfo).role}`}
        </p>
        <p className={styles.text}>Email: <strong>{info.email}</strong></p>
        <FieldError message={fieldErrors.email} />

        {formError ? <p className={styles.error} role="alert">{formError}</p> : null}

        {status === 'authed' ? (
          isApp ? (
            <p className={styles.text}>
              Вы уже вошли как {user?.email}. Приглашение предназначено для регистрации нового
              аккаунта — выйдите, чтобы использовать его.
            </p>
          ) : (
            <>
              <p className={styles.text}>Вы вошли как {user?.email}. Продолжить?</p>
              <button type="button" className={styles.primary} disabled={pending} onClick={() => void accept()}>
                {pending ? 'Принятие…' : 'Принять приглашение'}
              </button>
            </>
          )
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
              {pending ? 'Создание…' : isApp ? 'Создать аккаунт' : 'Создать аккаунт и вступить'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
