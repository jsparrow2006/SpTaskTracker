import { randomBytes, randomUUID } from 'node:crypto';
import type { AuthUser } from '@sptt/shared';
import type { Db } from './sqlite.js';

export interface UserRow {
  id: string;
  email: string;
  username: string;
  password_hash: string;
  created_at: number;
}

/** Безопасно отправлять клиенту — никогда не содержит hash. */
export type PublicUser = AuthUser;

export interface SessionRow {
  token: string;
  user_id: string;
  created_at: number;
  expires_at: number;
}

export const toPublicUser = (row: UserRow): PublicUser => ({
  id: row.id,
  email: row.email,
  username: row.username,
  createdAt: row.created_at,
});

/** Таблица `users`. Email и username уникальны без учёта регистра. */
export class UserRepository {
  constructor(private readonly db: Db) {}

  findByEmail(email: string): UserRow | undefined {
    return this.db.prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;
  }

  findByUsername(username: string): UserRow | undefined {
    return this.db.prepare('SELECT * FROM users WHERE username = ?').get(username) as
      | UserRow
      | undefined;
  }

  findById(id: string): UserRow | undefined {
    return this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  }

  /**
   * Создать пользователя. Бросает `UNIQUE` на дубликат email/username — вызывающий
   * код превращает это в 409, чтобы ограничение применялось SQLite, а не гонкой
   * между SELECT и INSERT.
   */
  create(params: { email: string; username: string; passwordHash: string }): UserRow {
    const row: UserRow = {
      id: randomUUID(),
      email: params.email,
      username: params.username,
      password_hash: params.passwordHash,
      created_at: Date.now(),
    };

    this.db
      .prepare(
        'INSERT INTO users (id, email, username, password_hash, created_at) VALUES (@id, @email, @username, @password_hash, @created_at)',
      )
      .run(row);

    return row;
  }

  count(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number };
    return row.n;
  }
}

/** Непрозрачные токены сессий в БД — можно отозвать в любой момент. */
export class SessionRepository {
  constructor(private readonly db: Db) {}

  create(userId: string, ttlMs: number): { token: string; expiresAt: number } {
    const token = randomBytes(32).toString('hex');
    const now = Date.now();
    const expiresAt = now + ttlMs;

    this.db
      .prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
      .run(token, userId, now, expiresAt);

    return { token, expiresAt };
  }

  /** Только неистёкшие сессии. */
  findByToken(token: string): SessionRow | undefined {
    return this.db
      .prepare('SELECT * FROM sessions WHERE token = ? AND expires_at > ?')
      .get(token, Date.now()) as SessionRow | undefined;
  }

  deleteByToken(token: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }

  deleteForUser(userId: string): void {
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  /** Уборка — вызывается на старте, чтобы таблица не росла неограниченно. */
  deleteExpired(): number {
    return this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now()).changes;
  }
}
