import styles from './FieldError.module.scss';

/**
 * Сообщение об ошибке валидации под конкретным полем формы.
 * Рендерится только при наличии `message`.
 */
export function FieldError({ message }: { message?: string | null }): React.JSX.Element | null {
  if (!message) return null;
  return (
    <span className={styles.error} role="alert">
      {message}
    </span>
  );
}
