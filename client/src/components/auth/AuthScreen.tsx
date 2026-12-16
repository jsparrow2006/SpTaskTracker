import { useState, type FormEvent } from 'react';
import { useAuthStore } from '../../stores/authStore';
import { ApiError } from '../../lib/api';
import { PasswordInput } from '../ui/PasswordInput';
import { FieldError } from '../ui/FieldError';
import styles from './AuthScreen.module.scss';

/**
 * Экран входа. Пока в системе нет ни одного аккаунта, вместо входа
 * показывается форма создания первого пользователя (bootstrap). Публичной
 * регистрации дальше нет: новые аккаунты создаются по приглашению
 * (страница `/invite/:token`) или CLI `create-user`.
 */
export function AuthScreen(): React.JSX.Element {
  const login = useAuthStore((state) => state.login);
  const setup = useAuthStore((state) => state.setup);
  const setupRequired = useAuthStore((state) => state.setupRequired);

  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  const isSetup = setupRequired === true;

  // Ошибка перестаёт быть актуальной, как только пользователь правит поле.
  const clearField = (field: string): void => {
    setFieldErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  };

  // Пока неизвестно, есть ли в системе пользователи, не показываем ни одну
  // из форм — иначе мелькнёт вход без возможности создать первого.
  if (setupRequired === null) {
    return (
      <div className={styles.page}>
        <div className={styles.card}>
          <div className={styles.brand}>
            <span className={styles.logo} aria-hidden="true">
              ST
            </span>
            <div>
              <h1>SpTaskTracker</h1>
              <p className={styles.subtitle}>Загрузка…</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    setPending(true);
    try {
      if (isSetup) {
        await setup(email, username, password);
      } else {
        await login(email, password);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setFieldErrors(err.fields);
        // Общее сообщение показываем только если сервер не привязал его к полям.
        setError(Object.keys(err.fields).length > 0 ? null : err.message);
      } else {
        setError(isSetup ? 'Не удалось создать пользователя' : 'Не удалось войти');
      }
    } finally {
      setPending(false);
    }
  };

  return (
    <div className={styles.page}>
      <form className={styles.card} onSubmit={(event) => void handleSubmit(event)}>
        <div className={styles.brand}>
          <span className={styles.logo} aria-hidden="true">
            ST
          </span>
          <div>
            <h1>SpTaskTracker</h1>
            <p className={styles.subtitle}>
              {isSetup
                ? 'Создание первого пользователя'
                : 'Задачи, доски и документация команды'}
            </p>
          </div>
        </div>

        <label className={styles.field}>
          <span>Email</span>
          <input
            type="email"
            name="email"
            autoComplete={isSetup ? 'email' : 'username'}
            className={fieldErrors.email ? styles.invalid : undefined}
            aria-invalid={fieldErrors.email ? true : undefined}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              clearField('email');
            }}
            required
            autoFocus
          />
          <FieldError message={fieldErrors.email} />
        </label>

        {isSetup ? (
          <label className={styles.field}>
            <span>Имя пользователя</span>
            <input
              type="text"
              name="username"
              autoComplete="username"
              className={fieldErrors.username ? styles.invalid : undefined}
              aria-invalid={fieldErrors.username ? true : undefined}
              value={username}
              onChange={(event) => {
                setUsername(event.target.value);
                clearField('username');
              }}
              minLength={3}
              maxLength={24}
              pattern="[A-Za-z0-9._-]+"
              title="3–24 символа: буквы, цифры, точки, дефис и подчёркивание"
              required
            />
            <FieldError message={fieldErrors.username} />
          </label>
        ) : null}

        <PasswordInput
          label={isSetup ? 'Пароль (минимум 8 символов)' : 'Пароль'}
          name="password"
          autoComplete={isSetup ? 'new-password' : 'current-password'}
          minLength={isSetup ? 8 : 1}
          required
          error={fieldErrors.password}
          value={password}
          onChange={(value) => {
            setPassword(value);
            clearField('password');
          }}
        />

        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}

        <button type="submit" className={styles.submit} disabled={pending}>
          {pending ? (isSetup ? 'Создание…' : 'Вход…') : isSetup ? 'Создать пользователя' : 'Войти'}
        </button>

        <p className={styles.hint}>
          {isSetup
            ? 'Это единственный раз, когда регистрация открыта: аккаунт станет владельцем системы.'
            : 'Нет аккаунта? Доступ выдаёт владелец или администратор проекта по приглашению.'}
        </p>
      </form>
    </div>
  );
}
