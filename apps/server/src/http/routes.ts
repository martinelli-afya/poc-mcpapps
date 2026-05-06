import type { Elysia } from 'elysia';
import { mountMcpRoute } from '../mcp/transport.js';
import { buildMcpServer } from '../mcp/server.js';
import { createAuditLogger } from '../audit/logger.js';
import { config } from '../config.js';

// Return type intentionally inferred — Elysia widens its instance type with each
// chained route.
export async function registerRoutes(app: Elysia) {
  const audit = createAuditLogger({ filePath: config.auditLogPath });
  const mcp = await buildMcpServer({ audit });
  app.get('/health', () => ({ ok: true }));
  await mountMcpRoute(app, mcp);
  return app;
}
