import { useState } from 'react';
import { Route, Routes, useNavigate } from 'react-router-dom';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { Capability, MemberDto, StatusDto, VersionDto } from '@sptt/shared';
import { api, ApiError, putProjectLogo } from '../lib/api';
import { useProjectStore } from '../stores/projectStore';
import { toast } from '../stores/toastStore';
import { SettingsShell } from '../components/settings/SettingsShell';
import { ProjectForm } from '../components/project/ProjectForm';
import styles from './SettingsPage.module.scss';

export function SettingsPage(): React.JSX.Element {
  const projectId = useProjectStore((state) => state.current?.project.id) ?? '';
  // Ссылки абсолютные: на сплэт-маршруте `settings/*` относительный `to`
  // накапливается к текущему pathname (`/settings/statuses/general`).
  const section = (name: string): string => `/projects/${projectId}/settings/${name}`;

  return (
    <SettingsShell
      nav={[
        { to: section('general'), label: 'Общие', end: true },
        { to: section('statuses'), label: 'Статусы задач', end: true },
        { to: section('types'), label: 'Типы', end: true },
        { to: section('versions'), label: 'Версии', end: true },
        { to: section('members'), label: 'Участники', end: true },
      ]}
    >
      <Routes>
        <Route path="general" element={<GeneralSection />} />
        <Route path="statuses" element={<StatusesSection />} />
        <Route path="types" element={<TypesSection />} />
        <Route path="versions" element={<VersionsSection />} />
        <Route path="members" element={<MembersSection />} />
        <Route path="*" element={<GeneralSection />} />
      </Routes>
    </SettingsShell>
  );
}

function GeneralSection(): React.JSX.Element {
  const current = useProjectStore((state) => state.current);
  const loadProject = useProjectStore((state) => state.loadProject);
  const removeProject = useProjectStore((state) => state.removeProject);
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  // Подтверждение удаления: панель раскрывается только по кнопке, а удаление
  // доступно после ввода названия проекта — случайное нажатие ничего не ломает.
  const [confirming, setConfirming] = useState(false);
  const [typedName, setTypedName] = useState('');
  const projectId = current?.project.id ?? '';
  const projectName = current?.project.name ?? '';
  const isOwner = current?.role === 'owner';

  const save = async (values: { name: string; prefix: string; docsPrefix: string; logoFile: File | null | undefined }): Promise<void> => {
    setPending(true);
    try {
      await api.patch(`/api/projects/${projectId}`, {
        name: values.name,
        prefix: values.prefix,
        docsPrefix: values.docsPrefix,
      });
      // Логотип: загрузить выбранный / удалить по запросу — той же формой.
      if (values.logoFile instanceof File) {
        await putProjectLogo(projectId, values.logoFile);
      } else if (values.logoFile === null) {
        await api.delete(`/api/projects/${projectId}/logo`);
      }
      await loadProject(projectId);
      toast.success('Настройки сохранены');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось сохранить');
    } finally {
      setPending(false);
    }
  };

  const remove = async (): Promise<void> => {
    if (typedName !== projectName) return;
    setPending(true);
    try {
      await removeProject(projectId);
      toast.success(`Проект «${projectName}» удалён`);
      navigate('/projects', { replace: true });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось удалить проект');
      setPending(false);
    }
  };

  return (
    <section className={styles.section}>
      <h2>Общие настройки</h2>
      <ProjectForm
        initialName={current?.project.name ?? ''}
        initialPrefix={current?.project.prefix ?? ''}
        initialDocsPrefix={current?.project.docsPrefix ?? ''}
        initialLogoUrl={current?.project.logoUrl ?? null}
        submitLabel="Сохранить"
        note="Смена префикса меняет только отображаемый ключ задач и документации, например OLD-7 → NEW-7. Номера и ссылки не меняются. Форматы логотипа: PNG, JPEG, WebP, SVG (до 2 МБ)."
        pending={pending}
        onSubmit={save}
      />
      {isOwner ? (
        <div className={styles.dangerZone}>
          <h3>Удаление проекта</h3>
          <p>
            Будут удалены все задачи проекта, документы, версии, участники, приглашения и
            настройки. Действие необратимо.
          </p>
          {confirming ? (
            <div className={styles.dangerConfirm}>
              <p>
                Чтобы подтвердить, введите название проекта: <strong>{projectName}</strong>
              </p>
              <input
                value={typedName}
                onChange={(event) => setTypedName(event.target.value)}
                placeholder="Название проекта"
                autoComplete="off"
                aria-label="Название проекта для подтверждения"
              />
              <span className={styles.rowActions}>
                <button
                  type="button"
                  className={styles.danger}
                  disabled={pending || typedName !== projectName}
                  onClick={() => void remove()}
                >
                  {pending ? 'Удаление…' : 'Удалить навсегда'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirming(false);
                    setTypedName('');
                  }}
                >
                  Отмена
                </button>
              </span>
            </div>
          ) : (
            <button type="button" className={styles.danger} onClick={() => setConfirming(true)}>
              Удалить проект
            </button>
          )}
        </div>
      ) : null}
    </section>
  );
}

/** Строка статуса: перетаскивание за ручку, inline-редактирование и удаление. */
function StatusRow({ status }: { status: StatusDto }): React.JSX.Element {
  const projectId = useProjectStore((state) => state.current?.project.id) ?? '';
  const loadProject = useProjectStore((state) => state.loadProject);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: status.id });
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDone, setEditDone] = useState(false);
  const [pending, setPending] = useState(false);

  const save = async (): Promise<void> => {
    if (!editName.trim()) return;
    setPending(true);
    try {
      await api.patch(`/api/projects/${projectId}/statuses/${status.id}`, { name: editName.trim(), isDone: editDone });
      setEditing(false);
      await loadProject(projectId);
      toast.success('Статус обновлён');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось сохранить статус');
    } finally {
      setPending(false);
    }
  };

  const remove = async (): Promise<void> => {
    const statuses = useProjectStore.getState().current?.statuses ?? [];
    const tasks = useProjectStore.getState().tasks.filter((task) => task.statusId === status.id);
    let moveTo: string | undefined;
    if (tasks.length > 0) {
      moveTo = statuses.find((item) => item.id !== status.id)?.id;
      if (!moveTo) {
        toast.error('Нельзя удалить единственный статус с задачами');
        return;
      }
      const target = statuses.find((item) => item.id === moveTo)?.name;
      if (!window.confirm(`В колонке «${status.name}» есть задачи. Перенести их в «${target}» и удалить статус?`)) return;
    } else if (!window.confirm(`Удалить статус «${status.name}»?`)) return;
    try {
      await api.delete(`/api/projects/${projectId}/statuses/${status.id}${moveTo ? `?moveTo=${moveTo}` : ''}`);
      await loadProject(projectId);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось удалить статус');
    }
  };

  const startEdit = (): void => {
    setEditName(status.name);
    setEditDone(status.isDone);
    setEditing(true);
  };

  return (
    <div
      ref={setNodeRef}
      className={styles.row}
      data-dragging={isDragging ? '' : undefined}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        className={styles.dragHandle}
        aria-label={`Перетащить статус ${status.name}`}
        title="Перетащить, чтобы изменить порядок"
        {...attributes}
        {...listeners}
      >
        ⠿
      </button>
      <div className={styles.rowBody}>
        {editing ? (
          <>
            <input
              value={editName}
              onChange={(event) => setEditName(event.target.value)}
              placeholder="Название статуса"
              aria-label="Название статуса"
            />
            <label className={styles.check}>
              <input type="checkbox" checked={editDone} onChange={(event) => setEditDone(event.target.checked)} /> Финальная
            </label>
            <span className={styles.rowActions}>
              <button type="button" className={styles.primary} disabled={pending || !editName.trim()} onClick={() => void save()}>
                Сохранить
              </button>
              <button type="button" onClick={() => setEditing(false)}>Отмена</button>
            </span>
          </>
        ) : (
          <>
            <span className={styles.rowLabel}>{status.name}{status.isDone ? ' · финальная' : ''}</span>
            <span className={styles.rowActions}>
              <button type="button" onClick={startEdit}>Изменить</button>
              <button type="button" className={styles.danger} onClick={() => void remove()}>Удалить</button>
            </span>
          </>
        )}
      </div>
    </div>
  );
}

function StatusesSection(): React.JSX.Element {
  const current = useProjectStore((state) => state.current);
  const loadProject = useProjectStore((state) => state.loadProject);
  // Создание без отдельной формы внизу: по кнопке «Добавить» сверху в конец
  // списка добавляется строка-заготовка, данные вводятся и сохраняются в ней.
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDone, setNewDone] = useState(false);
  const [pending, setPending] = useState(false);
  const projectId = current?.project.id ?? '';
  const statuses = current?.statuses ?? [];

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const refresh = async (): Promise<void> => loadProject(projectId);
  const create = async (): Promise<void> => {
    if (!newName.trim()) return;
    setPending(true);
    try {
      await api.post(`/api/projects/${projectId}/statuses`, { name: newName.trim(), isDone: newDone });
      setNewName('');
      setNewDone(false);
      setAdding(false);
      await refresh();
      toast.success('Статус создан');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось создать статус');
    } finally {
      setPending(false);
    }
  };
  const cancelAdd = (): void => {
    setAdding(false);
    setNewName('');
    setNewDone(false);
  };
  const handleDragEnd = (event: DragEndEvent): void => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = statuses.findIndex((item) => item.id === active.id);
    const newIndex = statuses.findIndex((item) => item.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const ids = arrayMove(statuses, oldIndex, newIndex).map((item) => item.id);
    void (async () => {
      try {
        await api.post(`/api/projects/${projectId}/statuses/reorder`, { ids });
        await refresh();
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Не удалось изменить порядок статусов');
      }
    })();
  };

  return (
    <section className={styles.section}>
      <div className={styles.sectionHeader}>
        <h2>Статусы задач</h2>
        <button type="button" onClick={() => setAdding(true)} disabled={adding}>＋ Добавить</button>
      </div>
      <p className={styles.note}>
        Порядок статусов здесь — порядок колонок на доске и в фильтрах. Перетащите статус за
        ручку «⠿», чтобы переместить его.
      </p>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={statuses.map((item) => item.id)} strategy={verticalListSortingStrategy}>
          <div className={styles.rowList}>
            {statuses.map((status) => (
              <StatusRow key={status.id} status={status} />
            ))}
            {adding ? (
              <div className={styles.row}>
                <div className={styles.rowBody}>
                  <input
                    autoFocus
                    value={newName}
                    onChange={(event) => setNewName(event.target.value)}
                    placeholder="Название статуса"
                    aria-label="Название статуса"
                  />
                  <label className={styles.check}>
                    <input type="checkbox" checked={newDone} onChange={(event) => setNewDone(event.target.checked)} /> Финальная
                  </label>
                  <span className={styles.rowActions}>
                    <button type="button" className={styles.primary} disabled={pending || !newName.trim()} onClick={() => void create()}>
                      Сохранить
                    </button>
                    <button type="button" onClick={cancelAdd}>Отмена</button>
                  </span>
                </div>
              </div>
            ) : null}
          </div>
        </SortableContext>
      </DndContext>
    </section>
  );
}

function TypesSection(): React.JSX.Element {
  const current = useProjectStore((state) => state.current);
  const loadProject = useProjectStore((state) => state.loadProject);
  // Создание — строкой-заготовкой в конце списка (кнопка «Добавить» сверху).
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState('#3B82F6');
  const [pending, setPending] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState('#3B82F6');
  const projectId = current?.project.id ?? '';

  const create = async (): Promise<void> => {
    if (!newName.trim()) return;
    setPending(true);
    try {
      await api.post(`/api/projects/${projectId}/types`, { name: newName.trim(), color: newColor });
      setNewName('');
      setNewColor('#3B82F6');
      setAdding(false);
      await loadProject(projectId);
      toast.success('Тип создан');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось создать тип');
    } finally {
      setPending(false);
    }
  };
  const cancelAdd = (): void => {
    setAdding(false);
    setNewName('');
    setNewColor('#3B82F6');
  };
  const save = async (): Promise<void> => {
    if (!editingId || !editName.trim()) return;
    setPending(true);
    try {
      await api.patch(`/api/projects/${projectId}/types/${editingId}`, { name: editName.trim(), color: editColor });
      setEditingId(null);
      await loadProject(projectId);
      toast.success('Тип обновлён');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось сохранить тип');
    } finally {
      setPending(false);
    }
  };
  const remove = async (typeId: string): Promise<void> => {
    const type = current?.types.find((item) => item.id === typeId);
    const tasks = useProjectStore.getState().tasks.filter((task) => task.typeId === typeId);
    let reassignTo: string | undefined;
    if (tasks.length > 0) {
      reassignTo = current?.types.find((item) => item.id !== typeId)?.id;
      if (!reassignTo || !window.confirm(`Тип «${type?.name}» используется задачами. Заменить его на «${current?.types.find((item) => item.id === reassignTo)?.name}» и удалить?`)) return;
    } else if (!window.confirm(`Удалить тип «${type?.name}»?`)) return;
    try {
      await api.delete(`/api/projects/${projectId}/types/${typeId}${reassignTo ? `?reassignTo=${reassignTo}` : ''}`);
      await loadProject(projectId);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось удалить тип');
    }
  };

  return (
    <section className={styles.section}>
      <div className={styles.sectionHeader}>
        <h2>Типы задач</h2>
        <button type="button" onClick={() => setAdding(true)} disabled={adding}>＋ Добавить</button>
      </div>
      <div className={styles.rowList}>
        {current?.types.map((type) => (
          <div key={type.id} className={styles.row}>
            <div className={styles.rowBody}>
              {editingId === type.id ? (
                <>
                  <input
                    value={editName}
                    onChange={(event) => setEditName(event.target.value)}
                    placeholder="Название типа"
                    aria-label="Название типа"
                  />
                  <input
                    type="color"
                    value={editColor}
                    onChange={(event) => setEditColor(event.target.value)}
                    aria-label="Цвет типа"
                  />
                  <span className={styles.rowActions}>
                    <button type="button" className={styles.primary} disabled={pending || !editName.trim()} onClick={() => void save()}>
                      Сохранить
                    </button>
                    <button type="button" onClick={() => setEditingId(null)}>Отмена</button>
                  </span>
                </>
              ) : (
                <>
                  <span className={styles.rowLabel}><i className={styles.color} style={{ background: type.color }} /> {type.name}</span>
                  <span className={styles.rowActions}>
                    <button
                      type="button"
                      onClick={() => {
                        setEditName(type.name);
                        setEditColor(type.color);
                        setEditingId(type.id);
                      }}
                    >
                      Изменить
                    </button>
                    <button type="button" className={styles.danger} onClick={() => void remove(type.id)}>Удалить</button>
                  </span>
                </>
              )}
            </div>
          </div>
        ))}
        {adding ? (
          <div className={styles.row}>
            <div className={styles.rowBody}>
              <input
                autoFocus
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder="Название типа"
                aria-label="Название типа"
              />
              <input
                type="color"
                value={newColor}
                onChange={(event) => setNewColor(event.target.value)}
                aria-label="Цвет типа"
              />
              <span className={styles.rowActions}>
                <button type="button" className={styles.primary} disabled={pending || !newName.trim()} onClick={() => void create()}>
                  Сохранить
                </button>
                <button type="button" onClick={cancelAdd}>Отмена</button>
              </span>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function VersionsSection(): React.JSX.Element {
  const current = useProjectStore((state) => state.current);
  const loadProject = useProjectStore((state) => state.loadProject);
  const [name, setName] = useState('');
  const [releaseDate, setReleaseDate] = useState('');
  const projectId = current?.project.id ?? '';

  const create = async (): Promise<void> => {
    if (!name.trim()) return;
    try {
      await api.post(`/api/projects/${projectId}/versions`, { name: name.trim(), releaseDate: releaseDate || null });
      setName('');
      setReleaseDate('');
      await loadProject(projectId);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось создать версию');
    }
  };
  const update = async (version: VersionDto, patch: { status?: 'development' | 'released'; releaseDate?: string | null }): Promise<void> => {
    try {
      await api.patch(`/api/projects/${projectId}/versions/${version.id}`, patch);
      await loadProject(projectId);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось обновить версию');
    }
  };
  const remove = async (version: VersionDto): Promise<void> => {
    if (!window.confirm(`Удалить версию «${version.name}»? Задачи останутся, но будут без версии.`)) return;
    try {
      await api.delete(`/api/projects/${projectId}/versions/${version.id}`);
      await loadProject(projectId);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось удалить версию');
    }
  };

  return (
    <section className={styles.section}>
      <h2>Версии</h2>
      <div className={styles.rowList}>
        {current?.versions.map((version) => (
          <div key={version.id} className={styles.row}>
            <span>{version.name} · {version.status === 'released' ? 'Выпущена' : 'В разработке'} · задач: {version.taskCount}</span>
            <span className={styles.rowActions}>
              <button type="button" onClick={() => void update(version, { status: version.status === 'released' ? 'development' : 'released' })}>
                {version.status === 'released' ? 'В разработку' : 'Выпустить'}
              </button>
              <button type="button" className={styles.danger} onClick={() => void remove(version)}>Удалить</button>
            </span>
          </div>
        ))}
      </div>
      <div className={styles.addRow}>
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Например, v1.2.0" />
        <input type="date" value={releaseDate} onChange={(event) => setReleaseDate(event.target.value)} />
        <button type="button" onClick={() => void create()}>Добавить</button>
      </div>
    </section>
  );
}

function MembersSection(): React.JSX.Element {
  const current = useProjectStore((state) => state.current);
  const loadProject = useProjectStore((state) => state.loadProject);
  const [login, setLogin] = useState('');
  const [role, setRole] = useState<'admin' | 'member' | 'viewer'>('member');
  const projectId = current?.project.id ?? '';
  const grants: Capability[] = ['task.delete', 'doc.delete'];

  const refresh = async (): Promise<void> => loadProject(projectId);
  const add = async (): Promise<void> => {
    if (!login.trim()) return;
    try {
      await api.post(`/api/projects/${projectId}/members`, { login: login.trim(), role });
      setLogin('');
      await refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось добавить участника');
    }
  };
  const changeRole = async (member: MemberDto, nextRole: MemberDto['role']): Promise<void> => {
    try {
      await api.patch(`/api/projects/${projectId}/members/${member.userId}`, { role: nextRole });
      await refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось изменить роль');
    }
  };
  const toggleGrant = async (member: MemberDto, capability: Capability): Promise<void> => {
    const next = member.grants.includes(capability) ? member.grants.filter((item) => item !== capability) : [...member.grants, capability];
    try {
      await api.put(`/api/projects/${projectId}/members/${member.userId}/permissions`, { capabilities: next });
      await refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось изменить права');
    }
  };
  const remove = async (member: MemberDto): Promise<void> => {
    if (!window.confirm(`Удалить участника ${member.username}?`)) return;
    try {
      await api.delete(`/api/projects/${projectId}/members/${member.userId}`);
      await refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось удалить участника');
    }
  };

  return (
    <section className={styles.section}>
      <h2>Участники</h2>
      <div className={styles.rowList}>
        {current?.members.map((member) => (
          <div key={member.userId} className={styles.memberRow}>
            <div>
              <strong>{member.username}</strong>
              <span>{member.email} · {member.role}</span>
            </div>
            <div className={styles.memberActions}>
              {member.role === 'member' ? grants.map((capability) => (
                <label key={capability}>
                  <input type="checkbox" checked={member.grants.includes(capability)} onChange={() => void toggleGrant(member, capability)} />
                  {capability === 'task.delete' ? 'Удаление задач' : 'Удаление документов'}
                </label>
              )) : null}
              <select value={member.role} onChange={(event) => void changeRole(member, event.target.value as MemberDto['role'])} disabled={member.role === 'owner'}>
                <option value="admin">Администратор</option>
                <option value="member">Участник</option>
                <option value="viewer">Наблюдатель</option>
              </select>
              <button type="button" onClick={() => void remove(member)}>Удалить</button>
            </div>
          </div>
        ))}
      </div>
      <div className={styles.addRow}>
        <input value={login} onChange={(event) => setLogin(event.target.value)} placeholder="Email или имя пользователя" />
        <select value={role} onChange={(event) => setRole(event.target.value as typeof role)}>
          <option value="admin">Администратор</option>
          <option value="member">Участник</option>
          <option value="viewer">Наблюдатель</option>
        </select>
        <button type="button" onClick={() => void add()}>Добавить</button>
      </div>
    </section>
  );
}
