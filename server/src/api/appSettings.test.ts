import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp, type BuiltApp } from '../app.js';
import { hashPassword } from '../auth/password.js';

interface Ctx {
  built: BuiltApp;
  app: FastifyInstance;
  cookies: Record<string, string>;
  userId: string;
}

async function createSession(
  app: FastifyInstance,
  built: BuiltApp,
  email: string,
  username: string,
): Promise<{ cookie: string; userId: string }> {
  const passwordHash = await hashPassword('password123');
  const user = built.users.create({ email, username, passwordHash });
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email, password: 'password123' },
  });
  const cookie = login.cookies.find((item) => item.name === 'sptt_sid')?.value;
  if (!cookie) throw new Error('нет cookie');
  return { cookie, userId: user.id };
}

describe('app settings API', () => {
  let ctx: Ctx;

  beforeEach(async () => {
    const built = await buildApp({ dbPath: ':memory:' });
    const app = built.app;
    // Первый пользователь — bootstrap: он управляет инвайтами.
    const first = await createSession(app, built, 'first@example.com', 'first');
    ctx = { built, app, cookies: { sptt_sid: first.cookie }, userId: first.userId };
  });

  afterEach(async () => {
    await ctx.app.close();
    ctx.built.db.close();
  });

  it('lets the first user create an app invite and register by link', async () => {
    const invite = await ctx.app.inject({
      method: 'POST',
      url: '/api/settings/invitations',
      cookies: ctx.cookies,
      payload: { email: 'newbie@example.com' },
    });
    expect(invite.statusCode, invite.body).toBe(201);
    const token = invite.json().inviteUrl.split('/').pop();
    expect(token).toBeTruthy();

    // Публичная страница приглашения видит email и пригласившего.
    const info = await ctx.app.inject({ method: 'GET', url: `/api/app-invitations/${token}` });
    expect(info.statusCode).toBe(200);
    expect(info.json().invitation.email).toBe('newbie@example.com');
    expect(info.json().invitation.invitedBy).toBe('first');

    // Регистрация по ссылке создаёт аккаунт и сессию.
    const register = await ctx.app.inject({
      method: 'POST',
      url: `/api/app-invitations/${token}/register`,
      payload: { email: 'newbie@example.com', username: 'newbie', password: 'password123' },
    });
    expect(register.statusCode, register.body).toBe(201);
    expect(register.json().user.username).toBe('newbie');
    expect(register.cookies.some((item) => item.name === 'sptt_sid')).toBe(true);

    // Повторная регистрация по тому же токену — отказ.
    const again = await ctx.app.inject({
      method: 'POST',
      url: `/api/app-invitations/${token}/register`,
      payload: { email: 'newbie@example.com', username: 'other', password: 'password123' },
    });
    expect(again.statusCode).toBe(400);
  });

  it('rejects duplicate active invites and registration with mismatched email', async () => {
    const first = await ctx.app.inject({
      method: 'POST',
      url: '/api/settings/invitations',
      cookies: ctx.cookies,
      payload: { email: 'dup@example.com' },
    });
    expect(first.statusCode).toBe(201);
    const duplicate = await ctx.app.inject({
      method: 'POST',
      url: '/api/settings/invitations',
      cookies: ctx.cookies,
      payload: { email: 'dup@example.com' },
    });
    expect(duplicate.statusCode).toBe(409);

    const token = first.json().inviteUrl.split('/').pop();
    const mismatch = await ctx.app.inject({
      method: 'POST',
      url: `/api/app-invitations/${token}/register`,
      payload: { email: 'other@example.com', username: 'someone', password: 'password123' },
    });
    expect(mismatch.statusCode).toBe(400);
    expect(mismatch.json().fields.email).toBeTruthy();
  });

  it('revokes invites and hides them from the list', async () => {
    const invite = await ctx.app.inject({
      method: 'POST',
      url: '/api/settings/invitations',
      cookies: ctx.cookies,
      payload: { email: 'gone@example.com' },
    });
    const id = invite.json().invitation.id;
    const revoke = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/settings/invitations/${id}`,
      cookies: ctx.cookies,
    });
    expect(revoke.statusCode).toBe(200);

    const list = await ctx.app.inject({ method: 'GET', url: '/api/settings/invitations', cookies: ctx.cookies });
    expect(list.json().invitations[0].status).toBe('revoked');

    const token = invite.json().inviteUrl.split('/').pop();
    const register = await ctx.app.inject({
      method: 'POST',
      url: `/api/app-invitations/${token}/register`,
      payload: { email: 'gone@example.com', username: 'goneuser', password: 'password123' },
    });
    expect(register.statusCode).toBe(400);
  });

  it('restricts invite management: plain member cannot, project admin can', async () => {
    // Обычный участник — не первый пользователь и без проектных ролей.
    const member = await createSession(ctx.app, ctx.built, 'member@example.com', 'member');
    const denied = await ctx.app.inject({
      method: 'GET',
      url: '/api/settings/invitations',
      cookies: { sptt_sid: member.cookie },
    });
    expect(denied.statusCode).toBe(403);

    // И создавать проекты тоже не может.
    const deniedCreate = await ctx.app.inject({
      method: 'POST',
      url: '/api/projects',
      cookies: { sptt_sid: member.cookie },
      payload: { name: 'Own', prefix: 'OWN' },
    });
    expect(deniedCreate.statusCode).toBe(403);

    // Первый пользователь делает его админом проекта — права появляются.
    const project = await ctx.app.inject({
      method: 'POST',
      url: '/api/projects',
      cookies: ctx.cookies,
      payload: { name: 'Team', prefix: 'TM' },
    });
    const addMember = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${project.json().project.id}/members`,
      cookies: ctx.cookies,
      payload: { login: 'member@example.com', role: 'admin' },
    });
    expect(addMember.statusCode, addMember.body).toBe(201);

    const allowed = await ctx.app.inject({
      method: 'GET',
      url: '/api/settings/invitations',
      cookies: { sptt_sid: member.cookie },
    });
    expect(allowed.statusCode).toBe(200);

    const allowedCreate = await ctx.app.inject({
      method: 'POST',
      url: '/api/projects',
      cookies: { sptt_sid: member.cookie },
      payload: { name: 'Own', prefix: 'OWN' },
    });
    expect(allowedCreate.statusCode).toBe(201);
  });

  it('manages MCP tokens: list always shows value, revoke cuts access', async () => {
    const created = await ctx.app.inject({
      method: 'POST',
      url: '/api/settings/mcp-tokens',
      cookies: ctx.cookies,
      payload: { name: 'agent' },
    });
    expect(created.statusCode, created.body).toBe(201);
    const token = created.json().token;
    expect(token).toMatch(/^mcp_/);
    expect(created.json().tokenInfo.name).toBe('agent');

    // Список всегда показывает значение — для копирования в настройках.
    const list = await ctx.app.inject({ method: 'GET', url: '/api/settings/mcp-tokens', cookies: ctx.cookies });
    expect(list.json().tokens).toHaveLength(1);
    expect(JSON.stringify(list.json())).toContain(token);

    // Отзыв — токен перестаёт работать.
    const id = created.json().tokenInfo.id;
    const revoke = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/settings/mcp-tokens/${id}`,
      cookies: ctx.cookies,
    });
    expect(revoke.statusCode).toBe(200);

    const mcp = await ctx.app.inject({
      method: 'POST',
      url: '/mcp',
      headers: { authorization: `Bearer ${token}` },
      payload: { jsonrpc: '2.0', id: 1, method: 'ping' },
    });
    expect(mcp.statusCode).toBe(401);
  });
});
