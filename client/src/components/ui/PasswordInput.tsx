import { useState } from 'react';
import styles from './PasswordInput.module.scss';

interface PasswordInputProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  name?: string;
  autoComplete?: string;
  placeholder?: string;
  minLength?: number;
  required?: boolean;
  autoFocus?: boolean;
  /** Ошибка валидации этого поля — выводится под инпутом. */
  error?: string | null;
  /** Дополнительные атрибуты инпута (например, `pattern`, `title`). */
  inputProps?: Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'type' | 'value' | 'onChange' | 'name' | 'autoComplete' | 'placeholder' | 'minLength' | 'required' | 'autoFocus'
  >;
}

/**
 * Поле пароля с кнопкой показать/скрыть (глаз). Состояние видимости локальное;
 * значение контролируется родителем.
 */
export function PasswordInput({
  value,
  onChange,
  label,
  name = 'password',
  autoComplete = 'current-password',
  placeholder,
  minLength,
  required = false,
  autoFocus = false,
  error,
  inputProps,
}: PasswordInputProps): React.JSX.Element {
  const [visible, setVisible] = useState(false);

  return (
    <label className={styles.field}>
      {label ? <span>{label}</span> : null}
      <span className={`${styles.wrap} ${error ? styles.invalid : ''}`}>
        <input
          {...inputProps}
          type={visible ? 'text' : 'password'}
          name={name}
          autoComplete={autoComplete}
          placeholder={placeholder}
          minLength={minLength}
          required={required}
          autoFocus={autoFocus}
          aria-invalid={error ? true : undefined}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <button
          type="button"
          className={styles.eye}
          tabIndex={-1}
          aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
          title={visible ? 'Скрыть пароль' : 'Показать пароль'}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? <EyeOffIcon /> : <EyeIcon />}
        </button>
      </span>
      {error ? (
        <span className={styles.error} role="alert">
          {error}
        </span>
      ) : null}
    </label>
  );
}

function EyeIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </svg>
  );
}

function EyeOffIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 3l18 18" />
      <path d="M10.6 6.2A9.6 9.6 0 0 1 12 6c6.5 0 10 6 10 6a17.4 17.4 0 0 1-3.4 4.1" />
      <path d="M6.5 7.4A17.6 17.6 0 0 0 2 12s3.5 6 10 6a9.7 9.7 0 0 0 3.6-.7" />
      <path d="M9.9 9.9a2.8 2.8 0 0 0 4 4" />
    </svg>
  );
}
