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

    // Прогресс родителя — по статусам сабтасок: сабтаска в Done → 1/1,
    // даже когда сам родитель остался в колонке Open.
    const parentView = await ctx.app.inject({
      method: 'GET',
      url: `/api/projects/${ctx.projectId}/tasks/${parent.id}`,
      cookies: ctx.cookies,
    });
    expect(parentView.json().task.subtaskCount).toBe(1);
    expect(parentView.json().task.doneSubtaskCount).toBe(1);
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

  it('numbers documents with docs prefix and manages sections', async () => {
    // Префикс документации хранится в проекте и участвует в ключах.
    const patch = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/projects/${ctx.projectId}`,
      cookies: ctx.cookies,
      payload: { docsPrefix: 'DOCX' },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json().project.docsPrefix).toBe('DOCX');

    const section = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/document-sections`,
      cookies: ctx.cookies,
      payload: { name: 'Руководства' },
    });
    expect(section.statusCode).toBe(201);
    const sectionId = section.json().section.id;

    const duplicate = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/document-sections`,
      cookies: ctx.cookies,
      payload: { name: 'руководства' },
    });
    expect(duplicate.statusCode).toBe(409);

    const first = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/documents`,
      cookies: ctx.cookies,
      payload: { title: 'Первый', sectionId },
    });
    expect(first.statusCode).toBe(201);
    expect(first.json().document.number).toBe(1);
    expect(first.json().document.key).toBe('DOCX-1');
    expect(first.json().document.sectionId).toBe(sectionId);

    const second = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/documents`,
      cookies: ctx.cookies,
      payload: { title: 'Второй' },
    });
    expect(second.json().document.number).toBe(2);
    expect(second.json().document.key).toBe('DOCX-2');
    expect(second.json().document.sectionId).toBeNull();

    // Удаление раздела оставляет документы «без раздела».
    const removed = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/projects/${ctx.projectId}/document-sections/${sectionId}`,
      cookies: ctx.cookies,
    });
    expect(removed.statusCode).toBe(200);
    const list = await ctx.app.inject({
      method: 'GET',
      url: `/api/projects/${ctx.projectId}/documents`,
      cookies: ctx.cookies,
    });
    const rows = list.json().documents as Array<{ sectionId: string | null; key: string }>;
    expect(rows.every((row) => row.sectionId === null)).toBe(true);
    expect(rows.map((row) => row.key).sort()).toEqual(['DOCX-1', 'DOCX-2']);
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

describe('task comments API', () => {
  let ctx: Ctx;
  let taskId: string;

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
    ctx = { built, app, cookies: { sptt_sid: owner.cookie }, userId: owner.userId, projectId: project.json().project.id };

    const task = await app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/tasks`,
      cookies: ctx.cookies,
      payload: { title: 'Комментируемая' },
    });
    taskId = task.json().task.id;
  });

  afterEach(async () => {
    await ctx.app.close();
    ctx.built.db.close();
  });

  it('creates, lists, edits and deletes comments', async () => {
    const created = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/tasks/${taskId}/comments`,
      cookies: ctx.cookies,
      payload: { bodyMd: 'Первый комментарий **важный**' },
    });
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json().comment.authorUsername).toBe('owner');
    const commentId = created.json().comment.id;

    const empty = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/tasks/${taskId}/comments`,
      cookies: ctx.cookies,
      payload: { bodyMd: '   ' },
    });
    expect(empty.statusCode).toBe(400);
    expect(empty.json().fields.bodyMd).toBeTruthy();

    const list = await ctx.app.inject({
      method: 'GET',
      url: `/api/projects/${ctx.projectId}/tasks/${taskId}/comments`,
      cookies: ctx.cookies,
    });
    expect(list.json().comments).toHaveLength(1);

    const patched = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/projects/${ctx.projectId}/tasks/${taskId}/comments/${commentId}`,
      cookies: ctx.cookies,
      payload: { bodyMd: 'Исправленный' },
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json().comment.bodyMd).toBe('Исправленный');
    expect(patched.json().comment.updatedAt).toBeGreaterThanOrEqual(patched.json().comment.createdAt);

    const removed = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/projects/${ctx.projectId}/tasks/${taskId}/comments/${commentId}`,
      cookies: ctx.cookies,
    });
    expect(removed.statusCode).toBe(204);

    const after = await ctx.app.inject({
      method: 'GET',
      url: `/api/projects/${ctx.projectId}/tasks/${taskId}/comments`,
      cookies: ctx.cookies,
    });
    expect(after.json().comments).toHaveLength(0);
  });

  it('forbids viewers from commenting and others from editing foreign comments', async () => {
    const viewer = await createSession(ctx.app, ctx.built, 'viewer@example.com', 'viewer');
    await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/members`,
      cookies: ctx.cookies,
      payload: { login: 'viewer@example.com', role: 'viewer' },
    });

    const denied = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/tasks/${taskId}/comments`,
      cookies: { sptt_sid: viewer.cookie },
      payload: { bodyMd: 'Я viewer' },
    });
    expect(denied.statusCode).toBe(403);

    // Viewer читать может.
    const readable = await ctx.app.inject({
      method: 'GET',
      url: `/api/projects/${ctx.projectId}/tasks/${taskId}/comments`,
      cookies: { sptt_sid: viewer.cookie },
    });
    expect(readable.statusCode).toBe(200);

    // Чужой member не может править комментарий owner'а.
    const member = await createSession(ctx.app, ctx.built, 'member@example.com', 'member');
    await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/members`,
      cookies: ctx.cookies,
      payload: { login: 'member@example.com', role: 'member' },
    });
    const own = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/tasks/${taskId}/comments`,
      cookies: ctx.cookies,
      payload: { bodyMd: 'Комментарий владельца' },
    });
    const foreignEdit = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/projects/${ctx.projectId}/tasks/${taskId}/comments/${own.json().comment.id}`,
      cookies: { sptt_sid: member.cookie },
      payload: { bodyMd: 'Взломано' },
    });
    expect(foreignEdit.statusCode).toBe(403);
  });
});

describe('project files API', () => {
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
    ctx = { built, app, cookies: { sptt_sid: owner.cookie }, userId: owner.userId, projectId: project.json().project.id };
  });

  afterEach(async () => {
    await ctx.app.close();
    ctx.built.db.close();
  });

  function multipart(filename: string, content: Buffer): { payload: Buffer; headers: Record<string, string> } {
    const boundary = '----sptttestboundary';
    const payload = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
      ),
      content,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    return { payload, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
  }

  it('uploads an image and serves it back inline', async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('fake-png-body')]);
    const form = multipart('pic.png', png);
    const uploaded = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/files`,
      cookies: ctx.cookies,
      headers: form.headers,
      payload: form.payload,
    });
    expect(uploaded.statusCode, uploaded.body).toBe(201);
    const file = uploaded.json().file;
    expect(file.filename).toBe('pic.png');
    expect(file.mime).toBe('image/png');
    expect(file.url).toContain(`/files/${file.id}`);

    const fetched = await ctx.app.inject({ method: 'GET', url: file.url, cookies: ctx.cookies });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.headers['content-type']).toBe('image/png');
    expect(fetched.headers['content-disposition']).toContain('inline');
    expect(fetched.rawPayload.equals(png)).toBe(true);
  });

  it('rejects unsupported extensions and requires task.edit for upload', async () => {
    const form = multipart('evil.exe', Buffer.from('MZ...'));
    const denied = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/files`,
      cookies: ctx.cookies,
      headers: form.headers,
      payload: form.payload,
    });
    expect(denied.statusCode).toBe(400);
    expect(denied.json().error).toContain('не поддерживается');

    const viewer = await createSession(ctx.app, ctx.built, 'viewer@example.com', 'viewer');
    await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/members`,
      cookies: ctx.cookies,
      payload: { login: 'viewer@example.com', role: 'viewer' },
    });
    const goodForm = multipart('ok.txt', Buffer.from('text'));
    const forbidden = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/files`,
      cookies: { sptt_sid: viewer.cookie },
      headers: goodForm.headers,
      payload: goodForm.payload,
    });
    expect(forbidden.statusCode).toBe(403);
  });

  it('lists task files from attachment and markdown mention, detaches only attachment', async () => {
    const task = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/tasks`,
      cookies: ctx.cookies,
      payload: { title: 'С файлами' },
    });
    const taskId = task.json().task.id;

    // Явная привязка при загрузке.
    const form = multipart('spec.pdf', Buffer.from('%PDF-fake'));
    const attached = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/files?taskId=${taskId}`,
      cookies: ctx.cookies,
      headers: form.headers,
      payload: form.payload,
    });
    expect(attached.statusCode, attached.body).toBe(201);
    expect(attached.json().file.attached).toBe(true);
    const attachedId = attached.json().file.id;

    // Файл, лишь упомянутый в описании.
    const mentionedForm = multipart('shot.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]));
    const mentioned = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/files`,
      cookies: ctx.cookies,
      headers: mentionedForm.headers,
      payload: mentionedForm.payload,
    });
    const mentionedId = mentioned.json().file.id;
    await ctx.app.inject({
      method: 'PATCH',
      url: `/api/projects/${ctx.projectId}/tasks/${taskId}`,
      cookies: ctx.cookies,
      payload: { descriptionMd: `См. ![скрин](${mentioned.json().file.url})` },
    });

    const list = await ctx.app.inject({
      method: 'GET',
      url: `/api/projects/${ctx.projectId}/tasks/${taskId}/files`,
      cookies: ctx.cookies,
    });
    expect(list.statusCode).toBe(200);
    const files = list.json().files;
    expect(files).toHaveLength(2);
    expect(files.find((f: { id: string }) => f.id === attachedId).attached).toBe(true);
    expect(files.find((f: { id: string }) => f.id === mentionedId).attached).toBe(false);

    // Открепление убирает только явную привязку; упоминание в тексте остаётся.
    const detach = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/projects/${ctx.projectId}/tasks/${taskId}/files/${attachedId}`,
      cookies: ctx.cookies,
    });
    expect(detach.statusCode).toBe(204);

    const after = await ctx.app.inject({
      method: 'GET',
      url: `/api/projects/${ctx.projectId}/tasks/${taskId}/files`,
      cookies: ctx.cookies,
    });
    const afterFiles = after.json().files;
    expect(afterFiles.map((f: { id: string }) => f.id)).toEqual([mentionedId]);
  });

  it('lists document files and detaches them', async () => {
    const doc = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/documents`,
      cookies: ctx.cookies,
      payload: { title: 'С файлами', contentMd: '' },
    });
    const documentId = doc.json().document.id;

    const form = multipart('note.txt', Buffer.from('note'));
    const uploaded = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/files?documentId=${documentId}`,
      cookies: ctx.cookies,
      headers: form.headers,
      payload: form.payload,
    });
    expect(uploaded.statusCode, uploaded.body).toBe(201);
    const fileId = uploaded.json().file.id;

    const list = await ctx.app.inject({
      method: 'GET',
      url: `/api/projects/${ctx.projectId}/documents/${documentId}/files`,
      cookies: ctx.cookies,
    });
    expect(list.json().files).toHaveLength(1);
    expect(list.json().files[0].attached).toBe(true);

    const detach = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/projects/${ctx.projectId}/documents/${documentId}/files/${fileId}`,
      cookies: ctx.cookies,
    });
    expect(detach.statusCode).toBe(204);

    const after = await ctx.app.inject({
      method: 'GET',
      url: `/api/projects/${ctx.projectId}/documents/${documentId}/files`,
      cookies: ctx.cookies,
    });
    expect(after.json().files).toHaveLength(0);
  });

  it('rejects attachment to a foreign or missing task', async () => {
    const form = multipart('x.txt', Buffer.from('x'));
    const missing = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/files?taskId=00000000-0000-4000-8000-000000000000`,
      cookies: ctx.cookies,
      headers: form.headers,
      payload: form.payload,
    });
    expect(missing.statusCode).toBe(404);
  });
});

describe('filter presets API', () => {
  let ctx: Ctx;

  const filters = { query: 'баг', statusId: 'st-1', assigneeId: 'none', versionId: '', sort: 'updated' as const };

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
    ctx = { built, app, cookies: { sptt_sid: owner.cookie }, userId: owner.userId, projectId: project.json().project.id };
  });

  afterEach(async () => {
    await ctx.app.close();
    ctx.built.db.close();
  });

  it('creates, lists, renames and deletes a preset', async () => {
    const created = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/filter-presets`,
      cookies: ctx.cookies,
      payload: { name: 'Мои баги', filters },
    });
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json().preset.filters).toEqual(filters);

    const list = await ctx.app.inject({
      method: 'GET',
      url: `/api/projects/${ctx.projectId}/filter-presets`,
      cookies: ctx.cookies,
    });
    expect(list.json().presets).toHaveLength(1);
    expect(list.json().presets[0].name).toBe('Мои баги');

    const renamed = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/projects/${ctx.projectId}/filter-presets/${created.json().preset.id}`,
      cookies: ctx.cookies,
      payload: { name: 'Баги спринта', filters: { ...filters, query: '' } },
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json().preset.name).toBe('Баги спринта');
    expect(renamed.json().preset.filters.query).toBe('');

    const removed = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/projects/${ctx.projectId}/filter-presets/${created.json().preset.id}`,
      cookies: ctx.cookies,
    });
    expect(removed.statusCode).toBe(200);

    const after = await ctx.app.inject({
      method: 'GET',
      url: `/api/projects/${ctx.projectId}/filter-presets`,
      cookies: ctx.cookies,
    });
    expect(after.json().presets).toHaveLength(0);
  });

  it('rejects duplicate preset names for the same user', async () => {
    const payload = { name: 'Дубль', filters };
    const first = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/filter-presets`,
      cookies: ctx.cookies,
      payload,
    });
    expect(first.statusCode).toBe(201);

    const second = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/filter-presets`,
      cookies: ctx.cookies,
      payload,
    });
    expect(second.statusCode).toBe(409);

    const emptyName = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/filter-presets`,
      cookies: ctx.cookies,
      payload: { name: '  ', filters },
    });
    expect(emptyName.statusCode).toBe(400);
  });

  it('keeps presets per user: members do not see foreign presets', async () => {
    const created = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/filter-presets`,
      cookies: ctx.cookies,
      payload: { name: 'Личный', filters },
    });
    expect(created.statusCode).toBe(201);
    const presetId = created.json().preset.id;

    const member = await createSession(ctx.app, ctx.built, 'member@example.com', 'member');
    const added = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/members`,
      cookies: ctx.cookies,
      payload: { login: 'member@example.com', role: 'member' },
    });
    expect(added.statusCode).toBe(201);

    // Участник видит только свои пресеты и может создать одноимённый.
    const memberList = await ctx.app.inject({
      method: 'GET',
      url: `/api/projects/${ctx.projectId}/filter-presets`,
      cookies: { sptt_sid: member.cookie },
    });
    expect(memberList.json().presets).toHaveLength(0);

    const memberCreate = await ctx.app.inject({
      method: 'POST',
      url: `/api/projects/${ctx.projectId}/filter-presets`,
      cookies: { sptt_sid: member.cookie },
      payload: { name: 'Личный', filters },
    });
    expect(memberCreate.statusCode).toBe(201);

    // Чужой пресет не редактируется и не удаляется.
    const patchForeign = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/projects/${ctx.projectId}/filter-presets/${presetId}`,
      cookies: { sptt_sid: member.cookie },
      payload: { name: 'Взлом' },
    });
    expect(patchForeign.statusCode).toBe(404);

    const deleteForeign = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/projects/${ctx.projectId}/filter-presets/${presetId}`,
      cookies: { sptt_sid: member.cookie },
    });
    expect(deleteForeign.statusCode).toBe(404);
  });
});
