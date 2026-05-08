import { readFile } from 'node:fs/promises';
import { createMcpApp, createAuditLogger } from '@mcp-forms/mcp-runtime';
import { config } from './config.js';
import {
  ConsultationsFixtureSchema,
} from './domain/types.js';
import { InMemoryConsultationsRepo } from './domain/consultations-repo.js';
import { registerListPatientConsultations } from './mcp/tools/list-patient-consultations.js';
import { registerGetConsultationDetails } from './mcp/tools/get-consultation-details.js';

const raw = await readFile(config.fixturePath, 'utf8');
const data = ConsultationsFixtureSchema.parse(JSON.parse(raw));
const repo = new InMemoryConsultationsRepo(data);

const audit = createAuditLogger({ filePath: config.auditLogPath });

const app = await createMcpApp({
  name: 'mcp-consultations',
  version: '0.1.0',
  audit,
  corsOrigins: ['http://localhost:5174', 'http://localhost:3000'],
  registerTools: (server) => {
    registerListPatientConsultations(server, repo, audit);
    registerGetConsultationDetails(server, repo, audit);
  },
});

app.listen(config.port, ({ port }) => {
  console.log(`mcp-consultations listening on :${port}`);
});
