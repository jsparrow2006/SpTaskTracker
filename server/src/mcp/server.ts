import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createHash } from 'node:crypto';
import type { Repositories } from '../server/context.js';
import { ApiError } from '../api/errors.js';
import { MCP_TOOLS, type McpTool } from './tools.js';

/**
 * MCP-сервер для агентов (Streamable HTTP, stateless-режим).
 *
 * Точка входа `POST /mcp` принимает JSON-RPC 2.0: `initialize`,
 * `notifications/initialized`, `tools/list`, `tools/call`, `ping`.
 * Авторизация — `Authorization: Bearer <token>` (или `?token=`) с токеном
 * из «Настроек приложения»; инструменты работают от имени владельца токена
 * и с его правами.
 *
 * Транспорт stateless: каждый POST обрабатывается независимо, ответ —
 * обычный `application/json` (SSE-стрим не используется).
 */

const SERVER_INFO = { name: 'sptt', title: 'SpTaskTracker', version: '0.1.0' };
const SUPPORTED_PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: number | string | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

// Коды ошибок JSON-RPC 2.0.
const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;

const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

function errorResponse(id: number | string | null, code: number, message: string, data?: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, error: { code, message, ...(data !== undefined ? { data } : {}) } };
}

/** Текст ошибки для агента: понятное сообщение без стектрейса. */
function describeError(error: unknown): { code: number; message: string } {
  if (error instanceof ApiError) return { code: INVALID_PARAMS, message: error.message };
  if (error instanceof Error && error.message) return { code: INTERNAL_ERROR, message: error.message };
  return { code: INTERNAL_ERROR, message: 'Внутренняя ошибка сервера' };
}

function toolResult(result: unknown): { content: Array<{ type: 'text'; text: string }>; isError: false } {
  return {
    content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result, null, 2) }],
    isError: false,
  };
}

function toolError(message: string): { content: Array<{ type: 'text'; text: string }>; isError: true } {
  return { content: [{ type: 'text', text: message }], isError: true };
}

async function handleRequest(
  message: JsonRpcRequest,
  tools: McpTool[],
  ctx: { repos: Repositories; userId: string },
): Promise<JsonRpcResponse | null> {
  const id = message.id ?? null;
  const isNotification = message.id === undefined || message.id === null;

  switch (message.method) {
    case 'initialize': {
      const requested = String(message.params?.protocolVersion ?? '');
      const protocolVersion = SUPPORTED_PROTOCOLS.includes(requested)
        ? requested
        : SUPPORTED_PROTOCOLS[0];
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions:
            'Таск-трекер SpTaskTracker. Начни с list_projects, затем get_project — ' +
            'в контексте проекта есть statusId/typeId/versionId/assigneeId для создания задач.',
        },
      };
    }

    case 'notifications/initialized':
    case 'notifications/cancelled':
      // Уведомления — без ответа (HTTP 202).
      return null;

    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };

    case 'tools/list':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema,
          })),
        },
      };

    case 'tools/call': {
      const params = (message.params ?? {}) as { name?: string; arguments?: Record<string, unknown> };
      const tool = tools.find((item) => item.name === params.name);
      if (!tool) return errorResponse(id, INVALID_PARAMS, `Неизвестный инструмент: ${String(params.name)}`);
      try {
        const result = await tool.handler(ctx, params.arguments ?? {});
        return { jsonrpc: '2.0', id, result: toolResult(result) };
      } catch (error) {
        const { message: text } = describeError(error);
        // Ошибки бизнес-логики — в result с isError, чтобы агент мог их прочитать.
        return { jsonrpc: '2.0', id, result: toolError(text) };
      }
    }

    default:
      if (isNotification) return null;
      return errorResponse(id, METHOD_NOT_FOUND, `Неизвестный метод: ${String(message.method)}`);
  }
}

/**
 * Зарегистрировать `POST /mcp`. Аутентификация — по MCP-токену; без него
 * 401 (браузерные cookie здесь не принимаются: агенты работают по токену).
 */
export function registerMcpRoutes(app: FastifyInstance, repos: Repositories): void {
  app.post('/mcp', async (request: FastifyRequest, reply: FastifyReply) => {
    // Токен: заголовок Authorization: Bearer <token> (основной способ) или ?token=.
    const header = request.headers.authorization ?? '';
    const bearer = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
    const query = (request.query as { token?: string } | undefined)?.token ?? '';
    const raw = bearer || query;
    if (!raw) {
      return reply.code(401).send({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32001, message: 'Требуется MCP-токен: Authorization: Bearer <token>' },
      });
    }

    const tokenRow = repos.mcpTokens.findByTokenHash(hashToken(raw));
    if (!tokenRow) {
      return reply.code(401).send({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32001, message: 'Недействительный MCP-токен' },
      });
    }
    repos.mcpTokens.touch(tokenRow.id);

    const body = request.body;
    const messages: JsonRpcRequest[] = Array.isArray(body) ? body : [body as JsonRpcRequest];
    if (messages.length === 0 || messages.some((m) => !m || typeof m !== 'object' || typeof m.method !== 'string')) {
      return reply.code(400).send(errorResponse(null, INVALID_REQUEST, 'Ожидается JSON-RPC запрос'));
    }

    const ctx = { repos, userId: tokenRow.user_id };
    const responses: JsonRpcResponse[] = [];
    for (const message of messages) {
      try {
        const response = await handleRequest(message, MCP_TOOLS, ctx);
        if (response) responses.push(response);
      } catch (error) {
        responses.push(errorResponse(message.id ?? null, INTERNAL_ERROR, describeError(error).message));
      }
    }

    // Все сообщения оказались уведомлениями — 202 без тела.
    if (responses.length === 0) return reply.code(202).send();
    return reply.send(Array.isArray(body) ? responses : responses[0]);
  });

  // Stateless-режим: SSE-стрим (GET) и сессии (DELETE) не поддерживаются.
  app.route({
    method: ['GET', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS'],
    url: '/mcp',
    handler: async (_request, reply) =>
      reply.code(405).header('allow', 'POST').send({ error: 'Поддерживается только POST /mcp' }),
  });
}
