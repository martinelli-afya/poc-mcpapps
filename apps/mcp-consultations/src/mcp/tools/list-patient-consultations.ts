import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { AuditLogger } from '@mcp-forms/mcp-runtime';
import type { ConsultationsRepo } from '../../domain/consultations-repo.js';

const inputSchema = {
  patient_id: z.string().describe('Identificador do paciente.'),
  since: z
    .string()
    .optional()
    .describe('Data ISO 8601 inclusiva — início do intervalo.'),
  until: z
    .string()
    .optional()
    .describe('Data ISO 8601 inclusiva — fim do intervalo.'),
  limit: z.number().int().positive().max(100).optional(),
} as const;

export function registerListPatientConsultations(
  server: McpServer,
  repo: ConsultationsRepo,
  audit: AuditLogger,
): void {
  server.tool(
    'list_patient_consultations',
    'Lista as consultas (atendimentos) de um paciente, opcionalmente ' +
      'filtradas por intervalo de datas. Retorna resumos (sem anamnese/conduta).',
    inputSchema,
    async (raw) => {
      const args = raw as {
        patient_id: string;
        since?: string;
        until?: string;
        limit?: number;
      };
      const items = repo.list(args);
      await audit.write({
        kind: 'tool_call',
        tool: 'list_patient_consultations',
        inputs: args,
        status: 'ok',
        count: items.length,
      });
      return {
        content: [
          {
            type: 'text',
            text:
              items.length === 0
                ? `Nenhuma consulta encontrada para ${args.patient_id}.`
                : `${items.length} consulta(s) encontrada(s).`,
          },
        ],
        structuredContent: { items },
      };
    },
  );
}
