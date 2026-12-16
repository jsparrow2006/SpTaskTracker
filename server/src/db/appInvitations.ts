import { randomUUID } from 'node:crypto';
import type { AppInvitationDto, AppInvitationStatus } from '@sptt/shared';
import type { Db } from './sqlite.js';

export interface AppInvitationRow {
  id: string;
  email: string;
  token_hash: string;
  invited_by: string;
  created_at: number;
  expires_at: number;
  accepted_at: number | null;
  accepted_by: string | null;
  revoked_at: number | null;
}

export const APP_INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function appInvitationStatus(row: AppInvitationRow, now = Date.now()): AppInvitationStatus {
  if (row.revoked_at !== null) return 'revoked';
  if (row.accepted_at !== null) return 'accepted';
  if (row.expires_at <= now) return 'expired';
  return 'pending';
}

/**
 * Приглашения в приложение: создают аккаунт без привязки к проекту.
 * Как и проектные инвайты — SHA-256-хэш токена, срок 7 дней, отзыв.
 */
export class AppInvitationRepository {
  constructor(private readonly db: Db) {}

  create(params: { email: string; tokenHash: string; invitedBy: string }): AppInvitationRow {
    const now = Date.now();
    const row: AppInvitationRow = {
      id: randomUUID(),
      email: params.email,
      token_hash: params.tokenHash,
      invited_by: params.invitedBy,
      created_at: now,
      expires_at: now + APP_INVITATION_TTL_MS,
      accepted_at: null,
      accepted_by: null,
      revoked_at: null,
    };
    this.db
      .prepare(
        `INSERT INTO app_invitations
           (id, email, token_hash, invited_by, created_at, expires_at)
         VALUES
           (@id, @email, @token_hash, @invited_by, @created_at, @expires_at)`,
      )
      .run(row);
    return row;
  }

  findByTokenHash(tokenHash: string): AppInvitationRow | undefined {
    return this.db.prepare('SELECT * FROM app_invitations WHERE token_hash = ?').get(tokenHash) as
      | AppInvitationRow
      | undefined;
  }

  listAll(): AppInvitationDto[] {
    const rows = this.db
      .prepare(
        `SELECT a.*, u.username AS invited_by_username
           FROM app_invitations a
           JOIN users u ON u.id = a.invited_by
          ORDER BY a.created_at DESC`,
      )
      .all() as Array<AppInvitationRow & { invited_by_username: string }>;

    return rows.map((row) => ({
      id: row.id,
      email: row.email,
      status: appInvitationStatus(row),
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      invitedBy: row.invited_by,
      invitedByUsername: row.invited_by_username,
    }));
  }

  /** Есть ли активное приглашение на email (для 409 на дубликат). */
  hasActiveForEmail(email: string): boolean {
    const row = this.db
      .prepare(
        `SELECT 1 AS x FROM app_invitations
          WHERE email = ? COLLATE NOCASE
            AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?`,
      )
      .get(email, Date.now()) as { x: number } | undefined;
    return row !== undefined;
  }

  revoke(id: string): boolean {
    return (
      this.db
        .prepare(
          `UPDATE app_invitations SET revoked_at = ?
            WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL`,
        )
        .run(Date.now(), id).changes > 0
    );
  }

  markAccepted(id: string, acceptedBy: string): void {
    this.db
      .prepare(
        `UPDATE app_invitations SET accepted_at = ?, accepted_by = ?
          WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL`,
      )
      .run(Date.now(), acceptedBy, id);
  }
}
