import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp, type BuiltApp } from '../app.js';
import { hashPassword } from '../auth/password.js';

interface Ctx {
  built: BuiltApp;
  app: FastifyInstance;
  cookies: Record<string, string>;
  userId: string;
  projectId: string;
}

async function createSession(app: FastifyInstance, built: BuiltApp, email: string, username: string): Promise<{ cookie: string; userId: string }> {
  const passwordHash = await hashPassword('password123');
  const user = built.users.create({ email, username, passwordHash });
  const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'password123' } });
  const cookie = login.cookies.find((item) => item.name === 'sptt_sid')?.value;
  if (!cookie) throw new Error('нет cookie');
  return { cookie, userId: user.id };
}

describe('project API', () => {
  let ctx: Ctx;

  beforeEach(async () => {
    const built = await buildApp({ dbPath: ':memory:' });
    const app = built.app;
    const owner = await createSession(app, built, 'owner@example.com', 'owner');
    const project = await app.inject({
      method: 'POST',
      url: '/api/projects',
      cookies: { sptt_sid: owner.cookie },
      payload: { name: 'Tracker', prefix: 'spt' },
    });
    if (project.statusCode !== 201) throw new Error(project.body);
    ctx = {
      built,
      app,
      cookies: { sptt_sid: owner.cookie },
      userId: owner.userId,
      projectId: project.json().project.id,
    };
  });

  afterEach(async () => {
    await ctx.app.close();
    ctx.built.db.close();
  });

  it('creates project defaults and returns context', async () => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/api/projects/${ctx.projectId}`,
      cookies: ctx.cookies,
    });
    expect(response.statusCode, response.body).toBe(200);
    const project = response.json().project;
    expect(project.project.prefix).toBe('SPT');
    expect(project.role).toBe('owner');
    expect(project.statuses.map((status: { name: string }) => status.name)).toEqual([
      'Open',
      'In Progress',
      'Testing',
      'Done',
    ]);
    expect(project.types.map((type: { name: string }) => type.name)).toEqual([
      'Задача',
      'Баг',
      'Story',
      'Улучшение',
    ]);
  });

  it('rejects duplicate prefix and invalid prefix', async () => {
    const duplicate = await ctx.app.inject({
      method: 'POST',
      url: '/api/projects',
      cookies: ctx.cookies,
      payload: { name: 'Another', prefix: 'SPT' },
    });
    expect(duplicate.statusCode).toBe(409);

    const invalid = await ctx.app.inject({
      method: 'POST',
      url: '/api/projects',
      cookies: ctx.cookies,
      payload: { name: 'Bad', prefix: '1' },
    });
    expect(invalid.statusCode).toBe(400);
  });

  it('creates, edits and moves tasks with subtasks', async () => {
    const created = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/tasks`,
      cookies: ctx.cookies,
      payload: { title: 'Story', typeId: undefined },
    });
    expect(created.statusCode).toBe(201);
    const parent = created.json().task;
    expect(parent.key).toBe('SPT-1');

    const subtask = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/tasks`,
      cookies: ctx.cookies,
      payload: { title: 'Подзадача', parentId: parent.id },
    });
    expect(subtask.statusCode).toBe(201);
    expect(subtask.json().task.parentId).toBe(parent.id);

    const statuses = (await ctx.app.inject({ method: 'GET', url: `/api/projects/${ctx.projectId}`, cookies: ctx.cookies })).json().project.statuses;
    const move = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/tasks/${subtask.json().task.id}/move`,
      cookies: ctx.cookies,
      payload: { statusId: statuses[3].id, index: 0 },
    });
    expect(move.statusCode).toBe(200);
    expect(move.json().task.statusId).toBe(statuses[3].id);
  });

  it('enforces member grants for deletion', async () => {
    const member = await createSession(ctx.app, ctx.built, 'member@example.com', 'member');
    const added = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/members`,
      cookies: ctx.cookies,
      payload: { login: 'member@example.com', role: 'member' },
    });
    expect(added.statusCode).toBe(201);

    const task = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/tasks`,
      cookies: ctx.cookies,
      payload: { title: 'Удаляемая' },
    });
    const taskId = task.json().task.id;

    const denied = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/projects/${ctx.projectId}/tasks/${taskId}`,
      cookies: { sptt_sid: member.cookie },
    });
    expect(denied.statusCode).toBe(403);

    const grant = await ctx.app.inject({
      method: 'PUT',
      url: `/api/projects/${ctx.projectId}/members/${member.userId}/permissions`,
      cookies: ctx.cookies,
      payload: { capabilities: ['task.delete'] },
    });
    expect(grant.statusCode).toBe(200);

    const allowed = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/projects/${ctx.projectId}/tasks/${taskId}`,
      cookies: { sptt_sid: member.cookie },
    });
    expect(allowed.statusCode).toBe(200);
  });

  it('keeps documents and attachments consistent', async () => {
    const doc = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/documents`,
      cookies: ctx.cookies,
      payload: { title: 'Guide', contentMd: '# Guide' },
    });
    expect(doc.statusCode).toBe(201);
    const document = doc.json().document;

    const task = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/tasks`,
      cookies: ctx.cookies,
      payload: { title: 'Task' },
    });
    const taskId = task.json().task.id;

    const attach = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/tasks/${taskId}/documents`,
      cookies: ctx.cookies,
      payload: { documentId: document.id },
    });
    expect(attach.statusCode).toBe(201);

    const stale = await ctx.app.inject({
      method: 'PUT',
      url: `/api/projects/${ctx.projectId}/documents/${document.id}`,
      cookies: ctx.cookies,
      payload: { title: 'Guide 2', contentMd: '# New', version: 1 },
    });
    expect(stale.statusCode).toBe(200);

    const conflict = await ctx.app.inject({
      method: 'PUT',
      url: `/api/projects/${ctx.projectId}/documents/${document.id}`,
      cookies: ctx.cookies,
      payload: { title: 'Guide 3', contentMd: '# Stale', version: 1 },
    });
    expect(conflict.statusCode).toBe(409);
  });

  it('creates and accepts invitations atomically', async () => {
    const invitation = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/invitations`,
      cookies: ctx.cookies,
      payload: { email: 'new@example.com', role: 'member' },
    });
    expect(invitation.statusCode).toBe(201);
    const token = invitation.json().inviteUrl.split('/').pop();

    const info = await ctx.app.inject({ method: 'GET', url: `/api/invitations/${token}` });
    expect(info.statusCode).toBe(200);
    expect(info.json().invitation.projectName).toBe('Tracker');

    const registered = await ctx.app.inject({
      method: 'POST',
      url: `/api/invitations/${token}/register`,
      payload: { email: 'new@example.com', username: 'newuser', password: 'password123' },
    });
    expect(registered.statusCode).toBe(201);
    expect(registered.json().user.username).toBe('newuser');

    const repeat = await ctx.app.inject({ method: 'POST', url: `/api/invitations/${token}/register`, payload: { email: 'new@example.com', username: 'other', password: 'password123' } });
    expect(repeat.statusCode).toBe(410);
  });
});
