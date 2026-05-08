import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { AuditLogger } from '@mcp-forms/mcp-runtime';
import type { ConsultationsRepo } from '../../domain/consultations-repo.js';

const inputSchema = {
  consultation_id: z.string().describe('ID da consulta.'),
} as const;

export function registerGetConsultationDetails(
  server: McpServer,
  repo: ConsultationsRepo,
  audit: AuditLogger,
): void {
  server.tool(
    'get_consultation_details',
    'Retorna o detalhe completo de uma consulta (anamnese, hipóteses, ' +
      'conduta, prescrições) a partir do seu ID.',
    inputSchema,
    async (raw) => {
      const args = raw as { consultation_id: string };
      const c = repo.get(args.consultation_id);
      if (!c) {
        await audit.write({
          kind: 'tool_call',
          tool: 'get_consultation_details',
          inputs: args,
          status: 'not_found',
        });
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Consulta ${args.consultation_id} não encontrada.`,
            },
          ],
        };
      }
      await audit.write({
        kind: 'tool_call',
        tool: 'get_consultation_details',
        inputs: args,
        status: 'ok',
      });
      return {
        content: [
          {
            type: 'text',
            text: `Consulta ${c.id} em ${c.date} — ${c.specialty} (${c.professional}).`,
          },
        ],
        structuredContent: c as unknown as Record<string, unknown>,
      };
    },
  );
}
