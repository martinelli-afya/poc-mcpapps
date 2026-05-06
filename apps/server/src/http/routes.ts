import { Elysia, t } from 'elysia';
import type OpenAI from 'openai';
import { mountMcpRoute } from '../mcp/transport.js';
import { buildMcpServer } from '../mcp/server.js';
import { createAuditLogger } from '../audit/logger.js';
import { createChatHandler } from '../chat/orchestrator.js';
import { config } from '../config.js';

export interface RegisterRoutesDeps {
  openai?: OpenAI;
}

// Return type intentionally inferred (Elysia widens its instance with each route).
export async function registerRoutes(
  app: Elysia,
  deps: RegisterRoutesDeps = {},
) {
  const audit = createAuditLogger({ filePath: config.auditLogPath });
  const mcp = await buildMcpServer({ audit });
  const chat = createChatHandler({ mcp, audit, openai: deps.openai });

  app.get('/health', () => ({ ok: true }));
  await mountMcpRoute(app, mcp);
  app.post(
    '/chat',
    async ({ body }) => chat(body as Parameters<typeof chat>[0]),
    {
      body: t.Object({
        messages: t.Array(
          t.Object({
            role: t.Union([t.Literal('user'), t.Literal('assistant')]),
            content: t.String(),
            tool_use_id: t.Optional(t.String()),
            tool_name: t.Optional(t.String()),
          }),
        ),
        tool_results: t.Optional(
          t.Array(
            t.Object({
              tool_use_id: t.String(),
              tool_name: t.String(),
              result: t.Unknown(),
            }),
          ),
        ),
      }),
    },
  );
  return app;
}
