import { Link } from 'react-router-dom';
import styles from './NotFoundPage.module.scss';

export function NotFoundPage(): React.JSX.Element {
  return (
    <main className={styles.page}>
      <h1>Страница не найдена</h1>
      <p>Возможно, проект удалён или у вас нет доступа.</p>
      <Link to="/projects">К проектам</Link>
    </main>
  );
}
