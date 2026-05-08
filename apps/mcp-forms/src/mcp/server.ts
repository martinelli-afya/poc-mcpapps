import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerCkdEpiFormResource } from './resources/ckd-epi-form.js';
import { registerCalculateCkdEpiTool } from './tools/ckd-epi.js';
import type { AuditLogger } from '@mcp-forms/mcp-runtime';

export async function buildMcpServer(deps: { audit: AuditLogger }): Promise<McpServer> {
  const server = new McpServer({ name: 'mcp-forms', version: '0.1.0' });
  await registerCkdEpiFormResource(server);
  registerCalculateCkdEpiTool(server, deps.audit);
  return server;
}
