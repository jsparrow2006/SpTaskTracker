import { useEffect, useState, type FormEvent } from 'react';
import type { AppInvitationDto, McpTokenDto } from '@sptt/shared';
import { api, ApiError } from '../lib/api';
import { toast } from '../stores/toastStore';
import styles from './AppSettingsPage.module.scss';

const STATUS_LABELS: Record<AppInvitationDto['status'], string> = {
  pending: 'Ожидает',
  accepted: 'Принято',
  revoked: 'Отозвано',
  expired: 'Истекло',
};

const formatDate = (value: number): string => new Date(value).toLocaleDateString('ru-RU');

/**
 * Общие настройки приложения: инвайты на регистрацию (первый пользователь
 * или админ/владелец проекта) и MCP-токены агентов (каждый — свои).
 */
export function AppSettingsPage(): React.JSX.Element {
  const [canManageInvites, setCanManageInvites] = useState(false);

  // Инвайты
  const [invitations, setInvitations] = useState<AppInvitationDto[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteFieldErrors, setInviteFieldErrors] = useState<Record<string, string>>({});
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [invitePending, setInvitePending] = useState(false);

  // MCP-токены
  const [tokens, setTokens] = useState<McpTokenDto[]>([]);
  const [tokenName, setTokenName] = useState('');
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [tokenPending, setTokenPending] = useState(false);

  const loadSettings = async (): Promise<void> => {
    try {
      const payload = await api.get<{ canManageInvites: boolean }>('/api/settings');
      setCanManageInvites(payload.canManageInvites);
      if (payload.canManageInvites) {
        const list = await api.get<{ invitations: AppInvitationDto[] }>('/api/settings/invitations');
        setInvitations(list.invitations);
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось загрузить настройки');
    }
  };

  const loadTokens = async (): Promise<void> => {
    try {
      const payload = await api.get<{ tokens: McpTokenDto[] }>('/api/settings/mcp-tokens');
      setTokens(payload.tokens);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось загрузить токены');
    }
  };

  useEffect(() => {
    void loadSettings();
    void loadTokens();
  }, []);

  const createInvite = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setInvitePending(true);
    setInviteError(null);
    setInviteFieldErrors({});
    setInviteUrl(null);
    try {
      const payload = await api.post<{ inviteUrl: string; invitation: AppInvitationDto }>(
        '/api/settings/invitations',
        { email: inviteEmail.trim() },
      );
      setInviteUrl(`${window.location.origin}${payload.inviteUrl}`);
      setInviteEmail('');
      await loadSettings();
      toast.success('Приглашение создано');
    } catch (err) {
      if (err instanceof ApiError) {
        setInviteFieldErrors(err.fields);
        setInviteError(Object.keys(err.fields).length > 0 ? null : err.message);
      } else {
        setInviteError('Не удалось создать приглашение');
      }
    } finally {
      setInvitePending(false);
    }
  };

  const revokeInvite = async (id: string): Promise<void> => {
    try {
      await api.delete(`/api/settings/invitations/${id}`);
      toast.success('Приглашение отозвано');
      await loadSettings();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось отозвать приглашение');
    }
  };

  const createToken = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setTokenPending(true);
    setTokenError(null);
    setNewToken(null);
    try {
      const payload = await api.post<{ token: string }>('/api/settings/mcp-tokens', {
        name: tokenName.trim(),
      });
      setNewToken(payload.token);
      setTokenName('');
      await loadTokens();
      toast.success('MCP-токен создан');
    } catch (err) {
      setTokenError(err instanceof ApiError ? err.message : 'Не удалось создать токен');
    } finally {
      setTokenPending(false);
    }
  };

  const revokeToken = async (id: string): Promise<void> => {
    try {
      await api.delete(`/api/settings/mcp-tokens/${id}`);
      toast.success('Токен отозван');
      await loadTokens();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Не удалось отозвать токен');
    }
  };

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <h1>Настройки приложения</h1>
        <p>Общие настройки SpTaskTracker: приглашения пользователей и доступ агентов через MCP.</p>
      </header>

      {/* --- MCP ------------------------------------------------------- */}
      <section className={styles.section}>
        <h2>MCP-доступ для агентов</h2>
        <p className={styles.hint}>
          Токен действует от вашего имени и с вашими правами. Сервер MCP:{' '}
          <code>{window.location.origin}/mcp</code> (Streamable HTTP, заголовок{' '}
          <code>{'Authorization: Bearer <token>'}</code>).
        </p>

        {newToken ? (
          <div className={styles.tokenReveal}>
            <p>
              Токен создан — сохраните его, значение больше не показывается:
            </p>
            <code className={styles.tokenValue}>{newToken}</code>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => {
                void navigator.clipboard.writeText(newToken ?? '');
                toast.success('Токен скопирован');
              }}
            >
              Скопировать
            </button>
          </div>
        ) : null}

        <form className={styles.form} onSubmit={(event) => void createToken(event)}>
          <label>
            <span>Имя токена</span>
            <input
              value={tokenName}
              placeholder="Например, Cursor"
              maxLength={100}
              onChange={(event) => setTokenName(event.target.value)}
              required
            />
          </label>
          <button type="submit" className={styles.primary} disabled={tokenPending || !tokenName.trim()}>
            {tokenPending ? 'Создание…' : 'Создать токен'}
          </button>
        </form>
        {tokenError ? <p className={styles.error} role="alert">{tokenError}</p> : null}

        {tokens.length > 0 ? (
          <ul className={styles.list}>
            {tokens.map((token) => (
              <li key={token.id}>
                <span className={styles.itemName}>{token.name}</span>
                <span className={styles.itemMeta}>
                  создан {formatDate(token.createdAt)}
                  {token.lastUsedAt ? ` · использован ${formatDate(token.lastUsedAt)}` : ' · не использовался'}
                </span>
                <button type="button" className={styles.danger} onClick={() => void revokeToken(token.id)}>
                  Отозвать
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.muted}>Токенов пока нет.</p>
        )}

        <details className={styles.help}>
          <summary>Как подключить агента</summary>
          <pre className={styles.pre}>
{`// Например, в конфиге MCP-клиента:
{
  "mcpServers": {
    "sptt": {
      "type": "streamableHttp",
      "url": "${window.location.origin}/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}`}
          </pre>
          <p className={styles.hint}>
            Инструменты: list_projects, get_project, list_tasks, get_task, create_task,
            update_task, move_task, delete_task, list_documents, get_document,
            create_document, update_document, list_comments, add_comment.
          </p>
        </details>
      </section>

      {/* --- Инвайты ---------------------------------------------------- */}
      <section className={styles.section}>
        <h2>Приглашения пользователей</h2>
        {canManageInvites ? (
          <>
            <p className={styles.hint}>
              Одноразовая ссылка на регистрацию аккаунта в приложении (7 дней). После
              регистрации пользователь попадёт в общий список — добавьте его в нужные проекты.
            </p>

            {inviteUrl ? (
              <div className={styles.tokenReveal}>
                <p>Ссылка создана — отправьте её приглашённому:</p>
                <code className={styles.tokenValue}>{inviteUrl}</code>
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

            <form className={styles.form} onSubmit={(event) => void createInvite(event)}>
              <label>
                <span>Email пользователя</span>
                <input
                  type="email"
                  value={inviteEmail}
                  className={inviteFieldErrors.email ? styles.invalid : undefined}
                  onChange={(event) => {
                    setInviteEmail(event.target.value);
                    setInviteFieldErrors({});
                  }}
                  required
                />
              </label>
              <button type="submit" className={styles.primary} disabled={invitePending || !inviteEmail.trim()}>
                {invitePending ? 'Создание…' : 'Создать приглашение'}
              </button>
            </form>
            {inviteError ? <p className={styles.error} role="alert">{inviteError}</p> : null}
            {inviteFieldErrors.email ? (
              <p className={styles.error} role="alert">{inviteFieldErrors.email}</p>
            ) : null}

            {invitations.length > 0 ? (
              <ul className={styles.list}>
                {invitations.map((invitation) => (
                  <li key={invitation.id}>
                    <span className={styles.itemName}>{invitation.email}</span>
                    <span className={styles.itemMeta}>
                      {STATUS_LABELS[invitation.status]} · создал {invitation.invitedByUsername}{' '}
                      {formatDate(invitation.createdAt)}
                    </span>
                    {invitation.status === 'pending' ? (
                      <button type="button" className={styles.danger} onClick={() => void revokeInvite(invitation.id)}>
                        Отозвать
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.muted}>Приглашений пока нет.</p>
            )}
          </>
        ) : (
          <p className={styles.muted}>
            Управление приглашениями доступно первому пользователю и администраторам проектов.
          </p>
        )}
      </section>
    </main>
  );
}
