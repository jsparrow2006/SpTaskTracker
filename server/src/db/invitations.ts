import { randomUUID } from 'node:crypto';
import type { ProjectRole } from '@sptt/shared';
import type { Db } from './sqlite.js';

export interface InvitationRow {
  id: string;
  project_id: string;
  email: string;
  role: Exclude<ProjectRole, 'owner'>;
  token_hash: string;
  invited_by: string;
  created_at: number;
  expires_at: number;
  accepted_at: number | null;
  accepted_by: string | null;
  revoked_at: number | null;
}

export type InvitationStatus = 'pending' | 'accepted' | 'revoked' | 'expired';

export interface InvitationListItem {
  id: string;
  email: string;
  role: Exclude<ProjectRole, 'owner'>;
  status: InvitationStatus;
  createdAt: number;
  expiresAt: number;
  invitedBy: string;
  invitedByUsername: string;
}

export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function invitationStatus(row: InvitationRow, now = Date.now()): InvitationStatus {
  if (row.revoked_at !== null) return 'revoked';
  if (row.accepted_at !== null) return 'accepted';
  if (row.expires_at <= now) return 'expired';
  return 'pending';
}

export class InvitationRepository {
  constructor(private readonly db: Db) {}

  /** Создать приглашение; активный дубликат на тот же email — конфликт. */
  create(params: {
    projectId: string;
    email: string;
    role: Exclude<ProjectRole, 'owner'>;
    tokenHash: string;
    invitedBy: string;
    expiresAt: number;
  }): InvitationRow {
    const now = Date.now();
    const row: InvitationRow = {
      id: randomUUID(),
      project_id: params.projectId,
      email: params.email,
      role: params.role,
      token_hash: params.tokenHash,
      invited_by: params.invitedBy,
      created_at: now,
      expires_at: params.expiresAt,
      accepted_at: null,
      accepted_by: null,
      revoked_at: null,
    };
    this.db
      .prepare(
        `INSERT INTO invitations
           (id, project_id, email, role, token_hash, invited_by, created_at, expires_at)
         VALUES
           (@id, @project_id, @email, @role, @token_hash, @invited_by, @created_at, @expires_at)`,
      )
      .run(row);
    return row;
  }

  findByTokenHash(tokenHash: string): InvitationRow | undefined {
    return this.db
      .prepare('SELECT * FROM invitations WHERE token_hash = ?')
      .get(tokenHash) as InvitationRow | undefined;
  }

  listForProject(projectId: string): InvitationListItem[] {
    const rows = this.db
      .prepare(
        `SELECT i.*, u.username AS invited_by_username
           FROM invitations i
           JOIN users u ON u.id = i.invited_by
          WHERE i.project_id = ?
          ORDER BY i.created_at DESC`,
      )
      .all(projectId) as Array<InvitationRow & { invited_by_username: string }>;

    return rows.map((row) => ({
      id: row.id,
      email: row.email,
      role: row.role,
      status: invitationStatus(row),
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      invitedBy: row.invited_by,
      invitedByUsername: row.invited_by_username,
    }));
  }

  /** Есть ли активное приглашение на email (для 409 на дубликат). */
  hasActiveForEmail(projectId: string, email: string): boolean {
    const row = this.db
      .prepare(
        `SELECT 1 AS x FROM invitations
          WHERE project_id = ? AND email = ? COLLATE NOCASE
            AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?`,
      )
      .get(projectId, email, Date.now()) as { x: number } | undefined;
    return row !== undefined;
  }

  revoke(projectId: string, invitationId: string): boolean {
    return (
      this.db
        .prepare(
          `UPDATE invitations SET revoked_at = ?
            WHERE id = ? AND project_id = ? AND accepted_at IS NULL AND revoked_at IS NULL`,
        )
        .run(Date.now(), invitationId, projectId).changes > 0
    );
  }

  /** Пометить принятым; возвращает строку до обновления для проверки. */
  markAccepted(invitationId: string, acceptedBy: string): void {
    this.db
      .prepare(
        `UPDATE invitations
            SET accepted_at = ?, accepted_by = ?
          WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL`,
      )
      .run(Date.now(), acceptedBy, invitationId);
  }
}
