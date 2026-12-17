import { useEffect, useRef, useState } from 'react';
import styles from './FilterBadge.module.scss';

export interface FilterBadgeOption {
  value: string;
  label: string;
}

interface FilterBadgeProps {
  /** Название фильтра: для aria и заголовка поиска. */
  label: string;
  value: string;
  options: FilterBadgeOption[];
  onChange: (value: string) => void;
  /** Показывать поле поиска в списке (длинные списки: исполнители, версии). */
  searchable?: boolean;
  /** Внешний класс корня (растяжение в тулбаре на узких экранах). */
  className?: string;
}

/**
 * Минималистичный фильтр-бэйдж вместо нативного select: кнопка с текущим
 * значением (приглушена, пока фильтр не задан) и выпадающий список опций
 * с поиском — для длинных списков (колонки, исполнители, версии).
 */
export function FilterBadge({ label, value, options, onChange, searchable = false, className }: FilterBadgeProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const selected = options.find((option) => option.value === value);
  const active = Boolean(value);
  const showSearch = searchable;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    if (showSearch) searchRef.current?.focus();
  }, [open, showSearch]);

  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? options.filter((option) => option.label.toLowerCase().includes(needle))
    : options;

  return (
    <div className={`${styles.root}${className ? ` ${className}` : ''}`} ref={rootRef}>
      <button
        type="button"
        className={active ? styles.badgeActive : styles.badge}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Фильтр: ${label}`}
        onClick={() => setOpen((current) => !current)}
      >
        <span className={styles.badgeText}>{selected?.label ?? label}</span>
        <span className={styles.caret} aria-hidden="true">▾</span>
      </button>

      {open ? (
        <div className={styles.dropdown} role="listbox" aria-label={label}>
          {showSearch ? (
            <input
              ref={searchRef}
              className={styles.search}
              value={query}
              placeholder={`${label}: поиск…`}
              aria-label={`Поиск по варианту «${label}»`}
              onChange={(event) => setQuery(event.target.value)}
            />
          ) : null}
          <div className={styles.options}>
            {filtered.length === 0 ? <div className={styles.empty}>Ничего не найдено</div> : null}
            {filtered.map((option) => (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={option.value === value}
                className={option.value === value ? styles.optionActive : styles.option}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
