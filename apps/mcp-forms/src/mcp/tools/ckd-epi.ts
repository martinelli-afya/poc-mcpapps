import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { ckdEpiCalculate } from '../../domain/ckd-epi-calculate.js';
import { validateCkdEpiInputs } from '@mcp-forms/shared';
import { CKD_EPI_RESOURCE_URI } from '../resources/ckd-epi-form.js';
import type { AuditLogger } from '@mcp-forms/mcp-runtime';
import type { CkdEpiInputs } from '@mcp-forms/shared';

const inputSchema = {
  creatinine: z
    .number()
    .describe('Creatinina sérica (numérico). Faixa plausível 0.1–15 mg/dL após conversão.'),
  creatinine_unit: z
    .enum(['mg/dL', 'umol/L'])
    .describe('Unidade da creatinina. mg/dL é o padrão.'),
  age: z.number().int().describe('Idade do paciente em anos (18–110).'),
  sex: z.enum(['M', 'F']).describe('Sexo biológico (M: masculino, F: feminino).'),
} as const;

export function registerCalculateCkdEpiTool(
  server: McpServer,
  audit: AuditLogger,
): void {
  registerAppTool(
    server,
    'calculate_ckd_epi',
    {
      description:
        'Calcula a TFG estimada via fórmula CKD-EPI 2021 race-free e retorna estágio KDIGO. ' +
        'Use quando o usuário pedir cálculo de função renal, TFG, eGFR, ou clearance estimado. ' +
        'Invoque IMEDIATAMENTE — mesmo sem ter os valores. Pode chamar com argumentos vazios ({}). ' +
        'O sistema renderiza um formulário interativo para o usuário preencher; ' +
        'NÃO peça os valores em texto.',
      inputSchema,
      _meta: { ui: { resourceUri: CKD_EPI_RESOURCE_URI } },
    },
    async (raw) => {
      const inputs = raw as CkdEpiInputs;
      const errors = validateCkdEpiInputs(inputs);
      if (errors.length > 0) {
        await audit.write({
          kind: 'tool_call',
          tool: 'calculate_ckd_epi',
          inputs,
          status: 'invalid_input',
          errors,
        });
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text:
                'Inputs inválidos:\n' +
                errors.map((e) => `- ${e.field}: ${e.message}`).join('\n'),
            },
          ],
          structuredContent: { errors },
        };
      }
      const result = ckdEpiCalculate(inputs);
      await audit.write({
        kind: 'tool_call',
        tool: 'calculate_ckd_epi',
        inputs,
        status: 'ok',
        result,
      });
      return {
        content: [
          {
            type: 'text',
            text: `TFG estimada: ${result.egfr_rounded} mL/min/1.73m² (${result.stage} — ${result.description}).`,
          },
        ],
        structuredContent: result as unknown as Record<string, unknown>,
      };
    },
  );
}
