import { createMcpApp, createAuditLogger } from '@mcp-forms/mcp-runtime';
import { config } from './config.js';
import { registerCkdEpiFormResource } from './mcp/resources/ckd-epi-form.js';
import { registerCalculateCkdEpiTool } from './mcp/tools/ckd-epi.js';

const audit = createAuditLogger({ filePath: config.auditLogPath });

const app = await createMcpApp({
  name: 'mcp-forms',
  version: '0.1.0',
  audit,
  corsOrigins: ['http://localhost:5174', 'http://localhost:3000'],
  registerResources: async (server) => {
    await registerCkdEpiFormResource(server);
  },
  registerTools: (server) => {
    registerCalculateCkdEpiTool(server, audit);
  },
});

app.listen(config.port, ({ port }) => {
  console.log(`mcp-forms listening on :${port}`);
});
