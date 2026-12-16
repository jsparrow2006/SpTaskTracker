import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp, type BuiltApp } from '../app.js';
import { hashPassword } from './password.js';

describe('auth routes', () => {
  let built: BuiltApp;
  let app: FastifyInstance;

  beforeEach(async () => {
    built = await buildApp({ dbPath: ':memory:' });
    app = built.app;
  });

  afterEach(async () => {
    await app.close();
    built.db.close();
  });

  it('GET /api/health is public', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });
  });

  it('GET /api/auth/me requires a session', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/auth/me' });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: 'Требуется авторизация' });
  });

  it('has no public registration route', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'a@example.com', username: 'alice', password: 'password123' },
    });
    expect(response.statusCode).toBe(404);
  });

  it('rejects unknown credentials with a generic 401', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'nobody@example.com', password: 'password123' },
    });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: 'Неверный email или пароль' });
  });

  it('logs in, keeps the session across requests and logs out', async () => {
    const passwordHash = await hashPassword('password123');
    built.users.create({
      email: 'alice@example.com',
      username: 'alice',
      passwordHash,
    });

    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'alice@example.com', password: 'password123' },
    });
    expect(login.statusCode).toBe(200);
    expect(login.json().user).toMatchObject({ email: 'alice@example.com', username: 'alice' });

    const cookie = login.cookies.find((item) => item.name === 'sptt_sid');
    expect(cookie).toBeDefined();
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite?.toLowerCase()).toBe('lax');

    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      cookies: { sptt_sid: cookie?.value ?? '' },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().user).toMatchObject({ email: 'alice@example.com' });

    const logout = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      cookies: { sptt_sid: cookie?.value ?? '' },
    });
    expect(logout.statusCode).toBe(200);

    const afterLogout = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      cookies: { sptt_sid: cookie?.value ?? '' },
    });
    expect(afterLogout.statusCode).toBe(401);
  });

  it('rejects a wrong password even when the email exists', async () => {
    const passwordHash = await hashPassword('password123');
    built.users.create({ email: 'bob@example.com', username: 'bob', passwordHash });

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'bob@example.com', password: 'wrong-password' },
    });
    expect(response.statusCode).toBe(401);
  });

  it('creates the first user through the setup form exactly once', async () => {
    const empty = await app.inject({ method: 'GET', url: '/api/auth/setup' });
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toEqual({ setupRequired: true });

    const invalid = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { email: 'not-an-email', username: 'bad user', password: 'short' },
    });
    expect(invalid.statusCode).toBe(400);
    // Ошибки разложены по полям, чтобы форма показала их под инпутами.
    expect(Object.keys(invalid.json().fields ?? {})).toEqual(
      expect.arrayContaining(['email', 'username', 'password']),
    );

    // Точка в имени пользователя разрешена.
    const created = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { email: 'root@example.com', username: 'root.admin', password: 'password123' },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().user).toMatchObject({ email: 'root@example.com', username: 'root.admin' });
    const cookie = created.cookies.find((item) => item.name === 'sptt_sid');
    expect(cookie).toBeDefined();

    // Сессия сразу валидна.
    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      cookies: { sptt_sid: cookie?.value ?? '' },
    });
    expect(me.statusCode).toBe(200);

    // Второй пользователь через setup невозможен.
    const after = await app.inject({ method: 'GET', url: '/api/auth/setup' });
    expect(after.json()).toEqual({ setupRequired: false });

    const repeat = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { email: 'second@example.com', username: 'second', password: 'password123' },
    });
    expect(repeat.statusCode).toBe(409);
  });
});
