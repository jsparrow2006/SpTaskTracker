import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { ProjectDto } from '@sptt/shared';
import { api, ApiError } from '../lib/api';
import { useProjectStore } from '../stores/projectStore';
import { toast } from '../stores/toastStore';
import styles from './ProjectsPage.module.scss';

export function ProjectsPage({ projects }: { projects: ProjectDto[] }): React.JSX.Element {
  const loadProjects = useProjectStore((state) => state.loadProjects);
  const [name, setName] = useState('');
  const [prefix, setPrefix] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      await api.post('/api/projects', { name, prefix });
      setName('');
      setPrefix('');
      toast.success('Проект создан');
      await loadProjects();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Не удалось создать проект');
    } finally {
      setPending(false);
    }
  };

  return (
    <main className={styles.page}>
      <section className={styles.panel}>
        <h1>Проекты</h1>
        <p className={styles.hint}>Создайте проект или выберите существующий.</p>
        <form className={styles.create} onSubmit={(event) => void handleCreate(event)}>
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Название проекта" required maxLength={100} />
          <input value={prefix} onChange={(event) => setPrefix(event.target.value.toUpperCase())} placeholder="Префикс, например SPT" required maxLength={10} />
          <button type="submit" disabled={pending}>{pending ? 'Создание…' : 'Создать'}</button>
        </form>
        {error ? <p className={styles.error}>{error}</p> : null}
      </section>

      <section className={styles.list}>
        {projects.length === 0 ? (
          <div className={styles.empty}>Пока нет проектов.</div>
        ) : (
          projects.map((project) => (
            <Link key={project.id} className={styles.card} to={`/projects/${project.id}`}>
              <span className={styles.logo}>{project.prefix}</span>
              <span className={styles.cardBody}>
                <strong>{project.name}</strong>
                <span>{project.prefix} · {project.taskCount} задач · {project.memberCount} участников</span>
              </span>
            </Link>
          ))
        )}
      </section>
    </main>
  );
}
