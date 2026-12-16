import { useToastStore } from '../../stores/toastStore';
import styles from './Toaster.module.scss';

/** Плавающие уведомления поверх всего интерфейса. */
export function Toaster(): React.JSX.Element {
  const toasts = useToastStore((state) => state.toasts);
  const dismiss = useToastStore((state) => state.dismiss);

  if (toasts.length === 0) return <></>;

  return (
    <div className={styles.toaster} aria-live="polite">
      {toasts.map((item) => (
        <button
          key={item.id}
          type="button"
          className={`${styles.toast} ${styles[item.kind] ?? ''}`}
          onClick={() => dismiss(item.id)}
        >
          {item.message}
        </button>
      ))}
    </div>
  );
}
