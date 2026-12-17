import { useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import type { AppInvitationDto, McpTokenDto } from '@sptt/shared';
import { api, ApiError } from '../lib/api';
import { toast } from '../stores/toastStore';
import { SettingsShell } from '../components/settings/SettingsShell';
import styles from './AppSettingsPage.module.scss';

const STATUS_LABELS: Record<AppInvitationDto['status'], string> = {
  pending: 'Ожидает',
  accepted: 'Принято',
  revoked: 'Отозвано',
  expired: 'Истекло',
};

const formatDate = (value: number): string => new Date(value).toLocaleDateString('ru-RU');

/**
 * Общие настройки приложения в стиле настроек проекта: разделы слева,
 * карточки-секции справа. «Приглашения» — регистрация аккаунтов (первый
 * пользователь или админ/владелец проекта), «MCP-доступ» — токены агентов
 * (каждый управляет только своими).
 */
export function AppSettingsPage(): React.JSX.Element {
  return (
    <SettingsShell
      nav={[
        { to: '/settings/invites', label: 'Приглашения', end: true },
        { to: '/settings/mcp', label: 'MCP-доступ', end: true },
      ]}
    >
      <Routes>
        <Route path="invites" element={<InvitesSection />} />
        <Route path="mcp" element={<McpSection />} />
        <Route path="*" element={<Navigate to="/settings/invites" replace />} />
      </Routes>
    </SettingsShell>
  );
}

// --- Приглашения -----------------------------------------------------------

function InvitesSection(): React.JSX.Element {
  const [canManageInvites, setCanManageInvites] = useState(false);
  const [invitations, setInvitations] = useState<AppInvitationDto[]>([]);
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const load = async (): Promise<void> => {
    try {
      const payload = await api.get<{ canManageInvites: boolean }>('/api/settings');
      setCanManageInvites(payload.canManageInvites);
      if (payload.canManageInvites) {
        const list = await api.get<{ invitations: AppInvitationDto[] }>('/api/settings/invitations');
        setInvitations(list.invitations);
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось загрузить приглашения');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const create = async (): Promise<void> => {
    setPending(true);
    setError(null);
    setFieldErrors({});
    setInviteUrl(null);
    try {
      const payload = await api.post<{ inviteUrl: string }>('/api/settings/invitations', {
        email: email.trim(),
      });
      setInviteUrl(`${window.location.origin}${payload.inviteUrl}`);
      setEmail('');
      await load();
      toast.success('Приглашение создано');
    } catch (err) {
      if (err instanceof ApiError) {
        setFieldErrors(err.fields);
        setError(Object.keys(err.fields).length > 0 ? null : err.message);
      } else {
        setError('Не удалось создать приглашение');
      }
    } finally {
      setPending(false);
    }
  };

  const revoke = async (id: string): Promise<void> => {
    try {
      await api.delete(`/api/settings/invitations/${id}`);
      toast.success('Приглашение отозвано');
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось отозвать приглашение');
    }
  };

  return (
    <section className={styles.section}>
      <h2>Приглашения пользователей</h2>
      {canManageInvites ? (
        <>
          <p className={styles.note}>
            Одноразовая ссылка на регистрацию аккаунта в приложении (7 дней). После регистрации
            пользователь попадёт в общий список — добавьте его в нужные проекты.
          </p>

          {inviteUrl ? (
            <div className={styles.reveal}>
              <p>Ссылка создана — отправьте её приглашённому:</p>
              <code>{inviteUrl}</code>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => {
                  void navigator.clipboard.writeText(inviteUrl);
                  toast.success('Ссылка скопирована');
                }}
              >
                Скопировать
              </button>
            </div>
          ) : null}

          <div className={styles.addRow}>
            <input
              type="email"
              value={email}
              placeholder="Email пользователя"
              className={fieldErrors.email ? styles.invalid : undefined}
              onChange={(event) => {
                setEmail(event.target.value);
                setFieldErrors({});
              }}
            />
            <button type="button" disabled={pending || !email.trim()} onClick={() => void create()}>
              {pending ? 'Создание…' : 'Создать приглашение'}
            </button>
          </div>
          {error ? <p className={styles.error} role="alert">{error}</p> : null}
          {fieldErrors.email ? <p className={styles.error} role="alert">{fieldErrors.email}</p> : null}

          <div className={styles.rowList}>
            {invitations.length === 0 ? (
              <p className={styles.muted}>Приглашений пока нет.</p>
            ) : (
              invitations.map((invitation) => (
                <div key={invitation.id} className={styles.row}>
                  <span>
                    <strong>{invitation.email}</strong>
                    <span className={styles.meta}>
                      {STATUS_LABELS[invitation.status]} · создал {invitation.invitedByUsername}{' '}
                      {formatDate(invitation.createdAt)}
                    </span>
                  </span>
                  {invitation.status === 'pending' ? (
                    <button type="button" onClick={() => void revoke(invitation.id)}>
                      Отозвать
                    </button>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </>
      ) : (
        <p className={styles.muted}>
          Управление приглашениями доступно первому пользователю и администраторам проектов.
        </p>
      )}
    </section>
  );
}

// --- MCP -------------------------------------------------------------------

function McpSection(): React.JSX.Element {
  const [tokens, setTokens] = useState<McpTokenDto[]>([]);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const load = async (): Promise<void> => {
    try {
      const payload = await api.get<{ tokens: McpTokenDto[] }>('/api/settings/mcp-tokens');
      setTokens(payload.tokens);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось загрузить токены');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const create = async (): Promise<void> => {
    setPending(true);
    setError(null);
    try {
      await api.post('/api/settings/mcp-tokens', { name: name.trim() });
      setName('');
      await load();
      toast.success('MCP-токен создан');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Не удалось создать токен');
    } finally {
      setPending(false);
    }
  };

  const copy = async (token: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(token);
      toast.success('Токен скопирован');
    } catch {
      toast.error('Не удалось скопировать токен');
    }
  };

  const revoke = async (id: string): Promise<void> => {
    try {
      await api.delete(`/api/settings/mcp-tokens/${id}`);
      toast.success('Токен отозван');
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось отозвать токен');
    }
  };

  return (
    <section className={styles.section}>
      <h2>MCP-доступ для агентов</h2>
      <p className={styles.note}>
        Токен действует от вашего имени и с вашими правами. Сервер MCP:{' '}
        <code>{window.location.origin}/mcp</code> (Streamable HTTP, заголовок{' '}
        <code>{'Authorization: Bearer <token>'}</code>).
      </p>

      <div className={styles.addRow}>
        <input
          value={name}
          placeholder="Имя токена, например Cursor"
          maxLength={100}
          onChange={(event) => setName(event.target.value)}
        />
        <button type="button" disabled={pending || !name.trim()} onClick={() => void create()}>
          {pending ? 'Создание…' : 'Создать токен'}
        </button>
      </div>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}

      <div className={styles.rowList}>
        {tokens.length === 0 ? (
          <p className={styles.muted}>Токенов пока нет.</p>
        ) : (
          tokens.map((token) => (
            <div key={token.id} className={styles.row}>
              <span>
                <strong>{token.name}</strong>
                {token.token ? (
                  <code className={styles.tokenValue}>{token.token}</code>
                ) : (
                  <span className={styles.tokenMissing}>
                    Значение не сохранено (токен создан до обновления) — пересоздайте токен.
                  </span>
                )}
                <span className={styles.meta}>
                  создан {formatDate(token.createdAt)}
                  {token.lastUsedAt ? ` · использован ${formatDate(token.lastUsedAt)}` : ' · не использовался'}
                </span>
              </span>
              <div className={styles.rowActions}>
                {token.token ? (
                  <button
                    type="button"
                    className={styles.copyButton}
                    aria-label={`Скопировать токен «${token.name}»`}
                    onClick={() => void copy(token.token!)}
                  >
                    ⧉
                  </button>
                ) : null}
                <button type="button" onClick={() => void revoke(token.id)}>
                  Отозвать
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <details className={styles.help}>
        <summary>Как подключить агента</summary>
        <pre>
{`{
  "mcpServers": {
    "sptt": {
      "type": "streamableHttp",
      "url": "${window.location.origin}/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}`}
        </pre>
        <p className={styles.muted}>
          Инструменты: list_projects, get_project, list_tasks, get_task, create_task, update_task,
          move_task, delete_task, list_documents, get_document, create_document, update_document,
          list_comments, add_comment.
        </p>
      </details>
    </section>
  );
}
