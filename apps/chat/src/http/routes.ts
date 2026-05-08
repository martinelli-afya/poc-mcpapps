import { Elysia, t } from 'elysia';
import { cors } from '@elysiajs/cors';
import type OpenAI from 'openai';
import { createAuditLogger } from '@mcp-forms/mcp-runtime';
import { config } from '../config.js';
import { parseMcpEndpoints } from '../mcp/endpoints-config.js';
import { McpAggregator } from '../mcp/aggregator.js';
import { createChatHandler } from '../chat/orchestrator.js';

export interface RegisterRoutesDeps {
  openai?: OpenAI;
}

export async function registerRoutes(
  app: Elysia,
  deps: RegisterRoutesDeps = {},
) {
  app.use(cors({ origin: ['http://localhost:5174'] }));

  const audit = createAuditLogger({ filePath: config.auditLogPath });
  const endpoints = parseMcpEndpoints(config.mcpEndpoints);
  const aggregator = new McpAggregator(endpoints);
  await aggregator.start();

  const chat = createChatHandler({
    aggregator,
    audit,
    openai: deps.openai,
  });

  app.get('/health', () => ({
    ok: true,
    mcps: aggregator.getStatus(),
  }));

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
