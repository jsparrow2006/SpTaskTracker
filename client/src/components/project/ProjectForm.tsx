import { useEffect, useState, type FormEvent } from 'react';
import styles from './ProjectForm.module.scss';

export interface ProjectFormValues {
  name: string;
  prefix: string;
  /** Префикс ключей документации (`DOC-3`). */
  docsPrefix: string;
  /**
   * Логотип: `File` — загрузить, `null` — удалить существующий,
   * `undefined` — не менять.
   */
  logoFile: File | null | undefined;
}

interface ProjectFormProps {
  initialName?: string;
  initialPrefix?: string;
  initialDocsPrefix?: string;
  /** Текущий логотип (показывается как превью, пока не выбран новый файл). */
  initialLogoUrl?: string | null;
  submitLabel: string;
  pendingLabel?: string;
  /** Пояснение под полями (например, о смене префикса). */
  note?: string;
  pending?: boolean;
  error?: string | null;
  onSubmit: (values: ProjectFormValues) => void | Promise<void>;
  onCancel?: () => void;
}

const LOGO_ACCEPT = 'image/png,image/jpeg,image/webp,image/svg+xml';

/**
 * Форма проекта (название + префикс + логотип) в стиле «Общих настроек»:
 * используется и для создания на странице «Проекты», и для правки в
 * настройках проекта.
 */
export function ProjectForm({
  initialName = '',
  initialPrefix = '',
  initialDocsPrefix = '',
  initialLogoUrl = null,
  submitLabel,
  pendingLabel = 'Сохранение…',
  note,
  pending = false,
  error = null,
  onSubmit,
  onCancel,
}: ProjectFormProps): React.JSX.Element {
  const [name, setName] = useState(initialName);
  const [prefix, setPrefix] = useState(initialPrefix);
  const [docsPrefix, setDocsPrefix] = useState(initialDocsPrefix);
  const [logoFile, setLogoFile] = useState<File | null | undefined>(undefined);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // Смена редактируемого проекта (например, переход между настройками) — обновляем поля.
  useEffect(() => {
    setName(initialName);
    setPrefix(initialPrefix);
    setDocsPrefix(initialDocsPrefix);
    setLogoFile(undefined);
  }, [initialName, initialPrefix, initialDocsPrefix]);

  // Локальное превью выбранного файла; освобождаем URL при замене/размонтировании.
  useEffect(() => {
    if (!logoFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(logoFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [logoFile]);

  const selectLogo = (file: File | undefined): void => {
    if (!file) return;
    setLogoFile(file);
  };

  const removeLogo = (): void => {
    // Есть исходный логотип — просим удалить его; просто выбранный файл — отменяем.
    setLogoFile(initialLogoUrl ? null : undefined);
  };

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void onSubmit({
      name: name.trim(),
      prefix: prefix.trim().toUpperCase(),
      docsPrefix: docsPrefix.trim().toUpperCase(),
      logoFile,
    });
  };

  // null — логотип помечен на удаление: превью скрываем.
  const shownLogo = previewUrl ?? (logoFile === null ? null : initialLogoUrl);

  return (
    <form className={styles.form} onSubmit={submit}>
      <div className={styles.logoRow}>
        {shownLogo ? (
          <img src={shownLogo} alt="Логотип проекта" />
        ) : (
          <span>{prefix || 'LOGO'}</span>
        )}
        <label className={styles.logoActions}>
          Загрузить логотип
          <input
            type="file"
            accept={LOGO_ACCEPT}
            onChange={(event) => {
              selectLogo(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
        </label>
        {shownLogo ? (
          <button type="button" className={styles.logoRemove} onClick={removeLogo}>
            Удалить
          </button>
        ) : null}
      </div>

      <label>
        Название
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={100}
          required
        />
      </label>
      <label>
        Префикс задач
        <input
          value={prefix}
          onChange={(event) => setPrefix(event.target.value.toUpperCase())}
          maxLength={10}
          required
        />
      </label>
      <label>
        Префикс документации
        <input
          value={docsPrefix}
          onChange={(event) => setDocsPrefix(event.target.value.toUpperCase())}
          maxLength={10}
          required
        />
      </label>
      {note ? <p className={styles.note}>{note}</p> : null}
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      <div className={styles.actions}>
        <button type="submit" disabled={pending}>
          {pending ? pendingLabel : submitLabel}
        </button>
        {onCancel ? (
          <button type="button" className={styles.cancel} onClick={onCancel}>
            Отмена
          </button>
        ) : null}
      </div>
    </form>
  );
}
