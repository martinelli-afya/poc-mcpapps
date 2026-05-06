import { App, PostMessageTransport } from '@modelcontextprotocol/ext-apps';
import type { CkdEpiInputs, CkdEpiResult } from '@mcp-forms/shared';

export interface CalculationFailure {
  ok: false;
  message: string;
  errors?: { field: string; message: string }[];
}

export interface CalculationSuccess {
  ok: true;
  result: CkdEpiResult;
}

export type CalculationOutcome = CalculationSuccess | CalculationFailure;

export interface McpAppHandle {
  calculateCkdEpi(inputs: CkdEpiInputs): Promise<CalculationOutcome>;
  announceResult(result: CkdEpiResult): Promise<void>;
  onThemeChange(handler: (theme: 'light' | 'dark' | undefined) => void): () => void;
}

export async function connectMcpApp(): Promise<McpAppHandle> {
  const app = new App(
    { name: 'ckd-epi-form', version: '0.1.0' },
    {},
  );

  const themeHandlers = new Set<(theme: 'light' | 'dark' | undefined) => void>();

  // onhostcontextchanged is lowercase (confirmed from dist/src/app.d.ts)
  // params type is McpUiHostContextChangedNotification["params"] = McpUiHostContext
  app.onhostcontextchanged = (params) => {
    for (const h of themeHandlers) h(params.theme);
  };

  // PostMessageTransport requires (eventTarget, eventSource) — not argument-less.
  // For a view (app running inside an iframe), both target and source are window.parent.
  await app.connect(new PostMessageTransport(window.parent, window.parent));

  return {
    async calculateCkdEpi(inputs) {
      try {
        const result = await app.callServerTool({
          name: 'calculate_ckd_epi',
          arguments: inputs as unknown as Record<string, unknown>,
        });
        if (result.isError) {
          const text =
            (result.content?.find((c) => c.type === 'text') as
              | { type: 'text'; text: string }
              | undefined)?.text ?? 'erro desconhecido';
          const errors = (result.structuredContent as
            | { errors?: { field: string; message: string }[] }
            | undefined)?.errors;
          return { ok: false, message: text, errors };
        }
        const sc = result.structuredContent as CkdEpiResult | undefined;
        if (!sc) {
          return { ok: false, message: 'Servidor não retornou structuredContent.' };
        }
        return { ok: true, result: sc };
      } catch (err) {
        return { ok: false, message: `Falha de comunicação: ${String(err)}` };
      }
    },

    async announceResult(result) {
      const md =
        `### Resultado CKD-EPI\n\n` +
        `- **TFG estimada:** ${result.egfr_rounded} mL/min/1.73m²\n` +
        `- **Estágio KDIGO:** ${result.stage} — ${result.description}\n` +
        `- **Versão da fórmula:** ${result.formula_version}\n` +
        `- **Calculado em:** ${result.calculated_at}`;
      await app.updateModelContext({
        content: [{ type: 'text', text: md }],
      });
    },

    onThemeChange(handler) {
      themeHandlers.add(handler);
      return () => themeHandlers.delete(handler);
    },
  };
}
