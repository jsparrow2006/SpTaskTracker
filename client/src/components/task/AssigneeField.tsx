import type { MemberDto } from '@sptt/shared';
import styles from './AssigneeField.module.scss';

interface AssigneeFieldProps {
  /** userId исполнителя или '' — не назначен. */
  value: string;
  onChange: (value: string) => void;
  members: MemberDto[];
  currentUserId: string | null;
}

/**
 * Поле исполнителя задачи: select участников + кнопка «Назначить на себя».
 * Используется при создании и редактировании задачи.
 */
export function AssigneeField({
  value,
  onChange,
  members,
  currentUserId,
}: AssigneeFieldProps): React.JSX.Element {
  return (
    <div className={styles.row}>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Не назначен</option>
        {members.map((member) => (
          <option key={member.userId} value={member.userId}>
            @{member.username}
          </option>
        ))}
      </select>
      {currentUserId ? (
        <button
          type="button"
          className={styles.selfButton}
          disabled={value === currentUserId}
          onClick={() => onChange(currentUserId)}
        >
          {value === currentUserId ? 'Назначено на вас' : 'Назначить на себя'}
        </button>
      ) : null}
    </div>
  );
}
