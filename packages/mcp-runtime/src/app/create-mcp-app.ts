import { Elysia } from 'elysia';
import { cors } from '@elysiajs/cors';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { mountMcpRoute } from '../transport.js';
import type { AuditLogger } from '../audit/logger.js';
import { createAuditLogger } from '../audit/logger.js';

export interface McpAppDeps {
  audit: AuditLogger;
}

export interface CreateMcpAppOptions {
  name: string;
  version: string;
  registerTools?: (server: McpServer, deps: McpAppDeps) => void | Promise<void>;
  registerResources?: (server: McpServer, deps: McpAppDeps) => void | Promise<void>;
  corsOrigins?: string[];
  audit?: AuditLogger;
  auditFilePath?: string;
}

export async function createMcpApp(opts: CreateMcpAppOptions) {
  const audit =
    opts.audit ??
    createAuditLogger({
      filePath: opts.auditFilePath ?? `./audit-logs/${opts.name}.ndjson`,
    });

  const mcp = new McpServer({ name: opts.name, version: opts.version });
  if (opts.registerResources) await opts.registerResources(mcp, { audit });
  if (opts.registerTools) await opts.registerTools(mcp, { audit });

  const app = new Elysia();
  if (opts.corsOrigins && opts.corsOrigins.length > 0) {
    app.use(cors({ origin: opts.corsOrigins }));
  }
  app.get('/health', () => ({ ok: true }));
  await mountMcpRoute(app, mcp);
  return app;
}
