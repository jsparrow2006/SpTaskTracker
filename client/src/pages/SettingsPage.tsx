import { useState } from 'react';
import { Route, Routes } from 'react-router-dom';
import type { Capability, MemberDto, VersionDto } from '@sptt/shared';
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
        { to: section('statuses'), label: 'Колонки', end: true },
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
  const [pending, setPending] = useState(false);
  const projectId = current?.project.id ?? '';

  const save = async (values: { name: string; prefix: string; logoFile: File | null | undefined }): Promise<void> => {
    setPending(true);
    try {
      await api.patch(`/api/projects/${projectId}`, { name: values.name, prefix: values.prefix });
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

  return (
    <section className={styles.section}>
      <h2>Общие настройки</h2>
      <ProjectForm
        initialName={current?.project.name ?? ''}
        initialPrefix={current?.project.prefix ?? ''}
        initialLogoUrl={current?.project.logoUrl ?? null}
        submitLabel="Сохранить"
        note="Смена префикса меняет только отображаемый ключ задач, например OLD-7 → NEW-7. Номера и ссылки не меняются. Форматы логотипа: PNG, JPEG, WebP, SVG (до 2 МБ)."
        pending={pending}
        onSubmit={save}
      />
    </section>
  );
}

function StatusesSection(): React.JSX.Element {
  const current = useProjectStore((state) => state.current);
  const loadProject = useProjectStore((state) => state.loadProject);
  const [name, setName] = useState('');
  const [isDone, setIsDone] = useState(false);
  const projectId = current?.project.id ?? '';

  const refresh = async (): Promise<void> => loadProject(projectId);
  const create = async (): Promise<void> => {
    if (!name.trim()) return;
    try {
      await api.post(`/api/projects/${projectId}/statuses`, { name: name.trim(), isDone });
      setName('');
      await refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось создать колонку');
    }
  };
  const remove = async (statusId: string): Promise<void> => {
    const status = current?.statuses.find((item) => item.id === statusId);
    const tasks = useProjectStore.getState().tasks.filter((task) => task.statusId === statusId);
    let moveTo: string | undefined;
    if (tasks.length > 0) {
      moveTo = current?.statuses.find((item) => item.id !== statusId)?.id;
      if (!moveTo || !window.confirm(`В колонке «${status?.name}» есть задачи. Перенести их в «${current?.statuses.find((item) => item.id === moveTo)?.name}» и удалить?`)) return;
    } else if (!window.confirm(`Удалить колонку «${status?.name}»?`)) return;
    try {
      await api.delete(`/api/projects/${projectId}/statuses/${statusId}${moveTo ? `?moveTo=${moveTo}` : ''}`);
      await refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось удалить колонку');
    }
  };

  return (
    <section className={styles.section}>
      <h2>Колонки</h2>
      <div className={styles.rowList}>
        {current?.statuses.map((status, index) => (
          <div key={status.id} className={styles.row}>
            <span>{index + 1}. {status.name}{status.isDone ? ' · финальная' : ''}</span>
            <button type="button" onClick={() => void remove(status.id)}>Удалить</button>
          </div>
        ))}
      </div>
      <div className={styles.addRow}>
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Название колонки" />
        <label><input type="checkbox" checked={isDone} onChange={(event) => setIsDone(event.target.checked)} /> Финальная</label>
        <button type="button" onClick={() => void create()}>Добавить</button>
      </div>
    </section>
  );
}

function TypesSection(): React.JSX.Element {
  const current = useProjectStore((state) => state.current);
  const loadProject = useProjectStore((state) => state.loadProject);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#3B82F6');
  const projectId = current?.project.id ?? '';

  const create = async (): Promise<void> => {
    if (!name.trim()) return;
    try {
      await api.post(`/api/projects/${projectId}/types`, { name: name.trim(), color });
      setName('');
      await loadProject(projectId);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось создать тип');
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
      <h2>Типы задач</h2>
      <div className={styles.rowList}>
        {current?.types.map((type) => (
          <div key={type.id} className={styles.row}>
            <span><i className={styles.color} style={{ background: type.color }} /> {type.name}</span>
            <button type="button" onClick={() => void remove(type.id)}>Удалить</button>
          </div>
        ))}
      </div>
      <div className={styles.addRow}>
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Название типа" />
        <input type="color" value={color} onChange={(event) => setColor(event.target.value)} />
        <button type="button" onClick={() => void create()}>Добавить</button>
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
              <button type="button" onClick={() => void remove(version)}>Удалить</button>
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
