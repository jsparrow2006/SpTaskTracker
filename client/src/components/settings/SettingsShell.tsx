import { NavLink } from 'react-router-dom';
import type { ReactNode } from 'react';
import styles from './SettingsShell.module.scss';

export interface SettingsNavItem {
  to: string;
  label: string;
  end?: boolean;
}

interface SettingsShellProps {
  nav: SettingsNavItem[];
  children: ReactNode;
}

/**
 * Общий каркас страниц настроек (проекта и приложения): колонка разделов
 * слева и контент справа. Адаптив: на узких экранах разделы становятся
 * горизонтальной лентой сверху.
 */
export function SettingsShell({ nav, children }: SettingsShellProps): React.JSX.Element {
  return (
    <div className={styles.page}>
      <nav className={styles.nav} aria-label="Разделы настроек">
        {nav.map((item) => (
          <NavLink
            key={item.to}
            end={item.end}
            to={item.to}
            className={({ isActive }) => (isActive ? styles.active : undefined)}
          >
            {item.label}
          </NavLink>
        ))}
      </nav>
      <div className={styles.content}>{children}</div>
    </div>
  );
}
