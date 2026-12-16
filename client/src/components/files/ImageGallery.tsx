import { useEffect, useState } from 'react';
import type { ProjectFileDto } from '@sptt/shared';
import { formatFileSize } from '../../lib/useProjectFiles';
import styles from './ImageGallery.module.scss';

interface ImageGalleryProps {
  images: ProjectFileDto[];
}

/**
 * Блок превью картинок задачи: сетка миниатюр, клик открывает лайтбокс
 * с полноразмерным просмотром (стрелки, Esc, клик по фону — закрыть).
 */
export function ImageGallery({ images }: ImageGalleryProps): React.JSX.Element | null {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  // Esc и стрелки — только пока лайтбокс открыт.
  useEffect(() => {
    if (openIndex === null) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpenIndex(null);
      else if (event.key === 'ArrowRight') setOpenIndex((i) => (i === null ? i : (i + 1) % images.length));
      else if (event.key === 'ArrowLeft') setOpenIndex((i) => (i === null ? i : (i - 1 + images.length) % images.length));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openIndex, images.length]);

  if (images.length === 0) return null;
  const open = openIndex !== null ? images[openIndex] : null;

  return (
    <section className={styles.section}>
      <h3>Изображения · {images.length}</h3>
      <div className={styles.grid}>
        {images.map((image, index) => (
          <button
            key={image.id}
            type="button"
            className={styles.thumb}
            onClick={() => setOpenIndex(index)}
            aria-label={`Открыть картинку ${image.filename}`}
          >
            <img src={image.url} alt={image.filename} loading="lazy" />
          </button>
        ))}
      </div>

      {open ? (
        <div
          className={styles.lightbox}
          role="dialog"
          aria-modal="true"
          aria-label={open.filename}
          onClick={() => setOpenIndex(null)}
        >
          <button
            type="button"
            className={styles.close}
            aria-label="Закрыть"
            onClick={() => setOpenIndex(null)}
          >
            ×
          </button>
          {images.length > 1 ? (
            <>
              <button
                type="button"
                className={`${styles.nav} ${styles.prev}`}
                aria-label="Предыдущая"
                onClick={(event) => {
                  event.stopPropagation();
                  setOpenIndex((i) => (i === null ? i : (i - 1 + images.length) % images.length));
                }}
              >
                ‹
              </button>
              <button
                type="button"
                className={`${styles.nav} ${styles.next}`}
                aria-label="Следующая"
                onClick={(event) => {
                  event.stopPropagation();
                  setOpenIndex((i) => (i === null ? i : (i + 1) % images.length));
                }}
              >
                ›
              </button>
            </>
          ) : null}
          <figure className={styles.figure} onClick={(event) => event.stopPropagation()}>
            <img src={open.url} alt={open.filename} />
            <figcaption>
              {open.filename} · {formatFileSize(open.size)}
            </figcaption>
          </figure>
        </div>
      ) : null}
    </section>
  );
}
