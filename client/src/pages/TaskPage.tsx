import { useNavigate, useParams } from 'react-router-dom';
import { useProjectStore } from '../stores/projectStore';
import { TaskDetail } from '../components/task/TaskDetail';
import styles from './TaskPage.module.scss';

/**
 * Отдельная страница просмотра задачи `/projects/:id/tasks/:taskId`.
 * Открывается по ссылке из ключа в карточке доски, из списка и по
 * номеру родительской задачи. Переиспользует общий TaskDetail.
 */
export function TaskPage(): React.JSX.Element {
  const { taskId = '' } = useParams();
  const navigate = useNavigate();
  const projectId = useProjectStore((state) => state.current?.project.id) ?? '';

  const close = (): void => {
    if (window.history.length > 1) navigate(-1);
    else navigate(`/projects/${projectId}/board`);
  };

  return (
    <div className={styles.page}>
      <TaskDetail
        taskId={taskId}
        variant="page"
        onClose={close}
        onOpenTask={(id) => navigate(`/projects/${projectId}/tasks/${id}`)}
      />
    </div>
  );
}
