import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import styles from './BurgerMenu.module.scss';

interface BurgerLink {
  to: string;
  label: string;
}

interface BurgerMenuProps {
  links: BurgerLink[];
  username: string | null;
  onLogout: () => void;
}

/**
 * Бургер-меню единой шапки: ссылки навигации (Доска, Список, Документы,
 * Настройки, Проекты), текущий пользователь и выход. Закрывается по клику
 * вне меню и по Escape.
 */
export function BurgerMenu({ links, username, onLogout }: BurgerMenuProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className={styles.wrap} ref={rootRef}>
      <button
        type="button"
        className={styles.burger}
        aria-label="Меню"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span aria-hidden="true" />
        <span aria-hidden="true" />
        <span aria-hidden="true" />
      </button>
      {open ? (
        <div className={styles.menu} role="menu">
          {links.map((link) => (
            <Link
              key={link.to}
              className={styles.item}
              role="menuitem"
              to={link.to}
              onClick={() => setOpen(false)}
            >
              {link.label}
            </Link>
          ))}
          <div className={styles.divider} role="separator" />
          {username ? <span className={styles.user}>@{username}</span> : null}
          <button
            type="button"
            className={styles.logout}
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
          >
            Выйти
          </button>
        </div>
      ) : null}
    </div>
  );
}
