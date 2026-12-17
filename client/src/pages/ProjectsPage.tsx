import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { ProjectDto } from '@sptt/shared';
import { api, ApiError, putProjectLogo } from '../lib/api';
import { useProjectStore } from '../stores/projectStore';
import { toast } from '../stores/toastStore';
import { ProjectForm, type ProjectFormValues } from '../components/project/ProjectForm';
import styles from './ProjectsPage.module.scss';

/**
 * Список проектов. Форма создания — общая с настройками проекта (`ProjectForm`),
 * открывается кнопкой «Добавить проект» и доступна первому пользователю или
 * админу/владельцу хотя бы одного проекта. Логотип можно загрузить сразу.
 */
export function ProjectsPage({ projects }: { projects: ProjectDto[] }): React.JSX.Element {
  const loadProjects = useProjectStore((state) => state.loadProjects);
  const [canCreateProject, setCanCreateProject] = useState(false);
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ canCreateProject: boolean }>('/api/settings')
      .then((payload) => setCanCreateProject(payload.canCreateProject))
      .catch(() => setCanCreateProject(false));
  }, []);

  const handleCreate = async (values: ProjectFormValues): Promise<void> => {
    setError(null);
    setPending(true);
    try {
      const payload = await api.post<{ project: ProjectDto }>('/api/projects', {
        name: values.name,
        prefix: values.prefix,
        docsPrefix: values.docsPrefix,
      });
      // Логотип — сразу после создания; ошибка логотипа не отменяет создание.
      if (values.logoFile) {
        try {
          await putProjectLogo(payload.project.id, values.logoFile);
        } catch (err) {
          toast.error(err instanceof ApiError ? err.message : 'Не удалось загрузить логотип');
        }
      }
      toast.success('Проект создан');
      setCreating(false);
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
        <div className={styles.panelHead}>
          <div>
            <h1>Проекты</h1>
            <p className={styles.hint}>Выберите существующий проект или создайте новый.</p>
          </div>
          {canCreateProject && !creating ? (
            <button type="button" className={styles.add} onClick={() => setCreating(true)}>
              ＋ Добавить проект
            </button>
          ) : null}
        </div>

        {creating ? (
          <div className={styles.createForm}>
            <ProjectForm
              submitLabel="Создать проект"
              pendingLabel="Создание…"
              note="Префиксы участвуют в ключах задач и документации проекта, например SPT-7 и DOC-3. Форматы логотипа: PNG, JPEG, WebP, SVG (до 2 МБ)."
              pending={pending}
              error={error}
              onSubmit={handleCreate}
              onCancel={() => {
                setCreating(false);
                setError(null);
              }}
            />
          </div>
        ) : null}
      </section>

      <section className={styles.list}>
        {projects.length === 0 ? (
          <div className={styles.empty}>Пока нет проектов.</div>
        ) : (
          projects.map((project) => (
            <Link key={project.id} className={styles.card} to={`/projects/${project.id}`}>
              {project.logoUrl ? (
                <img className={styles.logo} src={project.logoUrl} alt="" />
              ) : (
                <span className={styles.logo}>{project.prefix}</span>
              )}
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
