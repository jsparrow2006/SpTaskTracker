import { useRef, useState } from 'react';
import type { ProjectFileDto } from '@sptt/shared';
import { formatFileSize, type FileTarget } from '../../lib/useProjectFiles';
import styles from './FileBlock.module.scss';

interface FileBlockProps {
  files: ProjectFileDto[];
  pending: boolean;
  canUpload: boolean;
  target: FileTarget;
  onUpload: (files: Iterable<File>) => void;
  onDetach: (fileId: string) => void;
  /**
   * Скрывать картинки по умолчанию — они и так показаны в галерее
   * «Изображения». Кнопка «Показать все» раскрывает их временно.
   */
  hideImages?: boolean;
}

/** Иконка по типу файла: картинки — превью, остальное — расширение. */
function FileIcon({ file }: { file: ProjectFileDto }): React.JSX.Element {
  if (file.mime.startsWith('image/')) {
    return <img className={styles.iconImage} src={file.url} alt="" loading="lazy" />;
  }
  const ext = file.filename.includes('.') ? file.filename.split('.').pop()!.slice(0, 4) : 'file';
  return <span className={styles.iconExt}>{ext}</span>;
}

/**
 * Блок «Файлы» задачи или документа: загрузка любых файлов (кнопка «+»)
 * и список загруженных/упомянутых в Markdown с откреплением явно
 * прикреплённых. Картинки дополнительно попадают в галерею превью.
 */
export function FileBlock({
  files,
  pending,
  canUpload,
  target,
  onUpload,
  onDetach,
  hideImages = false,
}: FileBlockProps): React.JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null);
  const [showAll, setShowAll] = useState(false);

  const imageCount = files.filter((file) => file.mime.startsWith('image/')).length;
  // Картинки показывает галерея — по умолчанию не дублируем их в списке.
  const visible = hideImages && !showAll ? files.filter((file) => !file.mime.startsWith('image/')) : files;
  const hiddenImages = hideImages && !showAll && imageCount > 0;

  return (
    <section className={styles.section}>
      <div className={styles.head}>
        <h3>Файлы {files.length > 0 ? <span>· {files.length}</span> : null}</h3>
        <div className={styles.headActions}>
          {hiddenImages ? (
            <button type="button" className={styles.showAll} onClick={() => setShowAll(true)}>
              Показать все · {imageCount}
            </button>
          ) : showAll && imageCount > 0 ? (
            <button type="button" className={styles.showAll} onClick={() => setShowAll(false)}>
              Скрыть картинки
            </button>
          ) : null}
          {canUpload ? (
            <button
              type="button"
              className={styles.add}
              title="Загрузить файл"
              aria-label="Загрузить файл"
              disabled={pending}
              onClick={() => inputRef.current?.click()}
            >
              +
            </button>
          ) : null}
        </div>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            if (event.target.files) onUpload(event.target.files);
            event.target.value = '';
          }}
        />
      </div>

      {visible.length > 0 ? (
        <ul className={styles.list}>
          {visible.map((file) => (
            <li key={file.id} className={styles.row}>
              <FileIcon file={file} />
              <a className={styles.name} href={file.url} target="_blank" rel="noreferrer">
                {file.filename}
              </a>
              <span className={styles.meta}>{formatFileSize(file.size)}</span>
              {canUpload && file.attached ? (
                <button
                  type="button"
                  className={styles.detach}
                  title="Открепить файл"
                  aria-label={`Открепить ${file.filename}`}
                  disabled={pending}
                  onClick={() => onDetach(file.id)}
                >
                  ×
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.muted}>
          {visible.length === 0 && files.length > 0
            ? 'Картинки показаны в разделе «Изображения».'
            : canUpload
              ? 'Файлов нет — нажмите +, чтобы загрузить.'
              : 'Файлов нет.'}
        </p>
      )}
      {target.taskId || target.documentId ? null : <p className={styles.muted}>Файлы доступны после сохранения.</p>}
    </section>
  );
}
