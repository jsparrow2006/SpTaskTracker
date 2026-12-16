import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp, type BuiltApp } from '../app.js';
import { hashPassword } from '../auth/password.js';

interface Ctx {
  built: BuiltApp;
  app: FastifyInstance;
  mcpToken: string;
  cookies: Record<string, string>;
  projectId: string;
}

/** Сеанс + MCP-токен + проект с дефолтными колонками. */
async function setup(): Promise<Ctx> {
  const built = await buildApp({ dbPath: ':memory:' });
  const app = built.app;
  const passwordHash = await hashPassword('password123');
  built.users.create({ email: 'agent@example.com', username: 'agent', passwordHash });
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: 'agent@example.com', password: 'password123' },
  });
  const cookie = login.cookies.find((item) => item.name === 'sptt_sid')?.value;
  if (!cookie) throw new Error('нет cookie');
  const cookies = { sptt_sid: cookie };

  const token = await app.inject({
    method: 'POST',
    url: '/api/settings/mcp-tokens',
    cookies,
    payload: { name: 'test-agent' },
  });
  const project = await app.inject({
    method: 'POST',
    url: '/api/projects',
    cookies,
    payload: { name: 'MCP', prefix: 'MCP' },
  });

  return {
    built,
    app,
    mcpToken: token.json().token,
    cookies,
    projectId: project.json().project.id,
  };
}

function rpc(payload: Record<string, unknown>): Record<string, unknown> {
  return { jsonrpc: '2.0', ...payload };
}

describe('MCP server', () => {
  let ctx: Ctx;

  beforeEach(async () => {
    ctx = await setup();
  });

  afterEach(async () => {
    await ctx.app.close();
    ctx.built.db.close();
  });

  const call = (payload: Record<string, unknown>, token?: string) =>
    ctx.app.inject({
      method: 'POST',
      url: '/mcp',
      headers: { authorization: `Bearer ${token ?? ctx.mcpToken}` },
      payload,
    });

  it('rejects requests without a valid token', async () => {
    const anon = await ctx.app.inject({
      method: 'POST',
      url: '/mcp',
      payload: rpc({ id: 1, method: 'ping' }),
    });
    expect(anon.statusCode).toBe(401);

    const bad = await call(rpc({ id: 1, method: 'ping' }), 'mcp_wrong');
    expect(bad.statusCode).toBe(401);
  });

  it('handshakes: initialize + tools/list', async () => {
    const init = await call(
      rpc({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } } }),
    );
    expect(init.statusCode, init.body).toBe(200);
    expect(init.json().result.protocolVersion).toBe('2025-06-18');
    expect(init.json().result.serverInfo.name).toBe('sptt');
    expect(init.json().result.capabilities.tools).toBeTruthy();

    // Уведомление — 202 без тела.
    const notified = await call(rpc({ method: 'notifications/initialized' }));
    expect(notified.statusCode).toBe(202);

    const tools = await call(rpc({ id: 2, method: 'tools/list' }));
    const names = tools.json().result.tools.map((tool: { name: string }) => tool.name);
    expect(names).toContain('list_projects');
    expect(names).toContain('create_task');
    expect(names).toContain('update_document');
    expect(names).toContain('add_comment');
    for (const tool of tools.json().result.tools) {
      expect(tool.inputSchema.type).toBe('object');
    }
  });

  it('manages tasks via tools/call: create, update, move', async () => {
    const project = await call(rpc({ id: 1, method: 'tools/call', params: { name: 'get_project', arguments: { projectId: ctx.projectId } } }));
    const context = JSON.parse(project.json().result.content[0].text);
    const statusIds = context.statuses.map((status: { id: string }) => status.id);

    const created = await call(
      rpc({
        id: 2,
        method: 'tools/call',
        params: { name: 'create_task', arguments: { projectId: ctx.projectId, title: 'Задача от агента', statusId: statusIds[0] } },
      }),
    );
    expect(created.statusCode, created.body).toBe(200);
    const task = JSON.parse(created.json().result.content[0].text);
    expect(task.key).toBe('MCP-1');
    expect(created.json().result.isError).toBe(false);

    const updated = await call(
      rpc({
        id: 3,
        method: 'tools/call',
        params: { name: 'update_task', arguments: { projectId: ctx.projectId, taskId: task.id, descriptionMd: 'Описание **Markdown**' } },
      }),
    );
    expect(JSON.parse(updated.json().result.content[0].text).descriptionMd).toContain('Markdown');

    const moved = await call(
      rpc({
        id: 4,
        method: 'tools/call',
        params: { name: 'move_task', arguments: { projectId: ctx.projectId, taskId: task.id, statusId: statusIds[1], index: 0 } },
      }),
    );
    expect(JSON.parse(moved.json().result.content[0].text).statusId).toBe(statusIds[1]);

    // Сабтаска через parentId.
    const sub = await call(
      rpc({
        id: 5,
        method: 'tools/call',
        params: { name: 'create_task', arguments: { projectId: ctx.projectId, title: 'Подзадача', parentId: task.id } },
      }),
    );
    expect(JSON.parse(sub.json().result.content[0].text).parentId).toBe(task.id);

    const listed = await call(
      rpc({ id: 6, method: 'tools/call', params: { name: 'list_tasks', arguments: { projectId: ctx.projectId, query: 'агента' } } }),
    );
    const items = JSON.parse(listed.json().result.content[0].text);
    expect(items).toHaveLength(1);
    expect(items[0].key).toBe('MCP-1');
  });

  it('manages documents and comments via tools/call', async () => {
    const doc = await call(
      rpc({
        id: 1,
        method: 'tools/call',
        params: { name: 'create_document', arguments: { projectId: ctx.projectId, title: 'Спецификация', contentMd: '# Текст' } },
      }),
    );
    const created = JSON.parse(doc.json().result.content[0].text);
    expect(created.title).toBe('Спецификация');

    const updated = await call(
      rpc({
        id: 2,
        method: 'tools/call',
        params: { name: 'update_document', arguments: { projectId: ctx.projectId, documentId: created.id, contentMd: '# Обновлено' } },
      }),
    );
    const changed = JSON.parse(updated.json().result.content[0].text);
    expect(changed.contentMd).toContain('Обновлено');
    expect(changed.version).toBe(2);

    const task = await call(
      rpc({ id: 3, method: 'tools/call', params: { name: 'create_task', arguments: { projectId: ctx.projectId, title: 'С комментарием' } } }),
    );
    const taskRow = JSON.parse(task.json().result.content[0].text);
    const comment = await call(
      rpc({
        id: 4,
        method: 'tools/call',
        params: { name: 'add_comment', arguments: { projectId: ctx.projectId, taskId: taskRow.id, bodyMd: 'Готово **к проверке**' } },
      }),
    );
    expect(JSON.parse(comment.json().result.content[0].text).bodyMd).toContain('Готово');

    const comments = await call(
      rpc({ id: 5, method: 'tools/call', params: { name: 'list_comments', arguments: { projectId: ctx.projectId, taskId: taskRow.id } } }),
    );
    expect(JSON.parse(comments.json().result.content[0].text)).toHaveLength(1);
  });

  it('reports business errors as tool errors, not protocol errors', async () => {
    const missing = await call(
      rpc({ id: 1, method: 'tools/call', params: { name: 'get_task', arguments: { projectId: ctx.projectId, taskId: '00000000-0000-4000-8000-000000000000' } } }),
    );
    expect(missing.statusCode).toBe(200);
    expect(missing.json().result.isError).toBe(true);
    expect(missing.json().result.content[0].text).toContain('Задача не найдена');

    const unknown = await call(rpc({ id: 2, method: 'tools/call', params: { name: 'no_such_tool', arguments: {} } }));
    expect(unknown.json().error.code).toBe(-32602);

    const unknownMethod = await call(rpc({ id: 3, method: 'no/such/method' }));
    expect(unknownMethod.json().error.code).toBe(-32601);
  });

  it('enforces project permissions of the token owner', async () => {
    // Второй пользователь без участия в проекте не видит его через MCP.
    const passwordHash = await hashPassword('password123');
    ctx.built.users.create({ email: 'stranger@example.com', username: 'stranger', passwordHash });
    const login = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'stranger@example.com', password: 'password123' },
    });
    const cookie = login.cookies.find((item) => item.name === 'sptt_sid')?.value;
    const token = await ctx.app.inject({
      method: 'POST',
      url: '/api/settings/mcp-tokens',
      cookies: { sptt_sid: cookie! },
      payload: { name: 'stranger-token' },
    });

    const response = await call(
      rpc({ id: 1, method: 'tools/call', params: { name: 'list_tasks', arguments: { projectId: ctx.projectId } } }),
      token.json().token,
    );
    expect(response.json().result.isError).toBe(true);
    expect(response.json().result.content[0].text).toContain('нет доступа');
  });
});
