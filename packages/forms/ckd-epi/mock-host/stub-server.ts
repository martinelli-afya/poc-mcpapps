// Mock-host: simula o lado do host MCP Apps respondendo ao postMessage do form.
// Não é o McpServer real — é apenas o suficiente para o form funcionar em dev.
//
// Nota: ckdEpiCalculate foi inlineada aqui (em vez de importada de apps/server)
// para evitar problemas de resolução cross-workspace no TypeScript/Vite.
// Isso é aceitável pois o mock-host é dev-only.
import { validateCkdEpiInputs, type CkdEpiInputs } from '@mcp-forms/shared';
import type { CkdEpiResult, CkdEpiSex, CkdEpiStage } from '@mcp-forms/shared';

// ── Inline calc (espelho de apps/server/src/domain/ckd-epi-calculate.ts) ──

const UMOL_L_TO_MG_DL = 1 / 88.4;

function toMgDl(value: number, unit: 'mg/dL' | 'umol/L'): number {
  return unit === 'mg/dL' ? value : value * UMOL_L_TO_MG_DL;
}

function stageFor(egfr: number): CkdEpiStage {
  if (egfr >= 90) return 'G1';
  if (egfr >= 60) return 'G2';
  if (egfr >= 45) return 'G3a';
  if (egfr >= 30) return 'G3b';
  if (egfr >= 15) return 'G4';
  return 'G5';
}

const STAGE_DESCRIPTIONS: Record<CkdEpiStage, string> = {
  G1: 'Normal ou alta',
  G2: 'Levemente diminuída',
  G3a: 'Levemente a moderadamente diminuída',
  G3b: 'Moderadamente a severamente diminuída',
  G4: 'Severamente diminuída',
  G5: 'Falência renal',
};

function ckdEpiCalculate(inputs: CkdEpiInputs): CkdEpiResult {
  const scr = toMgDl(inputs.creatinine, inputs.creatinine_unit);
  const kappa = inputs.sex === 'F' ? 0.7 : 0.9;
  const alpha = inputs.sex === 'F' ? -0.241 : -0.302;
  const sexMultiplier = inputs.sex === 'F' ? 1.012 : 1.0;
  const ratio = scr / kappa;
  const minTerm = Math.pow(Math.min(ratio, 1), alpha);
  const maxTerm = Math.pow(Math.max(ratio, 1), -1.2);
  const ageTerm = Math.pow(0.9938, inputs.age);
  const egfr = 142 * minTerm * maxTerm * ageTerm * sexMultiplier;
  const egfrRounded = Math.round(egfr);
  const stage = stageFor(egfr);

  return {
    egfr,
    egfr_rounded: egfrRounded,
    stage,
    description: STAGE_DESCRIPTIONS[stage],
    formula_version: 'ckd-epi-2021',
    calculated_at: new Date().toISOString(),
    inputs_normalized: {
      creatinine_mg_dl: scr,
      age: inputs.age,
      sex: inputs.sex,
    },
  };
}

// ── JSON-RPC types ──

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: number | string;
  method: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: number | string;
  result?: unknown;
  error?: { code: number; message: string };
}

// ── Mock host ──

export function attachMockHost(iframe: HTMLIFrameElement): () => void {
  function send(msg: unknown) {
    iframe.contentWindow?.postMessage(msg, '*');
  }

  function onMessage(event: MessageEvent) {
    if (event.source !== iframe.contentWindow) return;
    const data = event.data;

    if (data?.type === 'ui-lifecycle-iframe-ready') {
      // Sinal do form: pronto pra receber renderData. Não enviamos nada nesta POC.
      return;
    }

    if (data?.jsonrpc === '2.0' && typeof data.method === 'string') {
      handleJsonRpc(data as JsonRpcRequest).then(send).catch((err) => {
        send({
          jsonrpc: '2.0',
          id: (data as JsonRpcRequest).id,
          error: { code: -32603, message: String(err) },
        } satisfies JsonRpcResponse);
      });
    }
  }

  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}

async function handleJsonRpc(req: JsonRpcRequest): Promise<JsonRpcResponse> {
  switch (req.method) {
    case 'initialize':
      return {
        jsonrpc: '2.0',
        id: req.id,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: { tools: {} },
          serverInfo: { name: 'mock-host', version: '0.0.1' },
        },
      };

    case 'tools/call': {
      const params = req.params as { name?: string; arguments?: unknown };
      if (params.name !== 'calculate_ckd_epi') {
        return {
          jsonrpc: '2.0',
          id: req.id,
          error: { code: -32601, message: `tool não conhecida: ${params.name}` },
        };
      }
      const inputs = params.arguments as CkdEpiInputs;
      const errors = validateCkdEpiInputs(inputs);
      if (errors.length > 0) {
        return {
          jsonrpc: '2.0',
          id: req.id,
          result: {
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
          },
        };
      }
      const out = ckdEpiCalculate(inputs);
      return {
        jsonrpc: '2.0',
        id: req.id,
        result: {
          content: [
            {
              type: 'text',
              text: `TFG estimada: ${out.egfr_rounded} mL/min/1.73m² (${out.stage} — ${out.description}).`,
            },
          ],
          structuredContent: out,
        },
      };
    }

    default:
      return {
        jsonrpc: '2.0',
        id: req.id,
        error: { code: -32601, message: `método não implementado: ${req.method}` },
      };
  }
}
