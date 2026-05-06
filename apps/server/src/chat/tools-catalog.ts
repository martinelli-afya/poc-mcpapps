import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { zodToJsonSchema } from 'zod-to-json-schema';

/**
 * Tool no formato esperado pelo OpenAI Chat Completions API
 * (que é o que Databricks Model Serving expõe).
 */
export interface OpenAiToolSpec {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
  // Local-only metadata: não vai pro provider; usado pelo orchestrator.
  _ui_resource_uri?: string;
}

interface RegisteredTool {
  name?: string;
  description?: string;
  inputSchema?: unknown;
  _meta?: Record<string, unknown>;
  enabled?: boolean;
}

/**
 * Lê os tools registrados no McpServer e converte para o formato OpenAI/Databricks.
 * Usa a API interna `_registeredTools` do SDK (plain object, not Map).
 * O `inputSchema` é um ZodObject; convertemos para JSON Schema com zod-to-json-schema.
 * O `_meta` tem `_meta["ui/resourceUri"]` e `_meta.ui.resourceUri` normalizados
 * pelo registerAppTool do @modelcontextprotocol/ext-apps.
 */
export async function buildOpenAiToolsCatalog(server: McpServer): Promise<OpenAiToolSpec[]> {
  const internal = (server as unknown as {
    _registeredTools?: Record<string, RegisteredTool>;
  })._registeredTools;

  if (!internal) {
    throw new Error(
      'Não foi possível ler tools do McpServer; SDK pode ter mudado.',
    );
  }

  const out: OpenAiToolSpec[] = [];

  for (const [name, t] of Object.entries(internal)) {
    // Skip disabled tools
    if (t.enabled === false) continue;

    // Convert Zod schema to JSON schema for OpenAI API.
    // The SDK stores inputSchema as a ZodObject after getZodSchemaObject().
    let parameters: Record<string, unknown> = { type: 'object', properties: {} };
    if (t.inputSchema) {
      try {
        const jsonSchema = zodToJsonSchema(t.inputSchema as Parameters<typeof zodToJsonSchema>[0], {
          strictUnions: true,
          pipeStrategy: 'input',
        });
        parameters = jsonSchema as Record<string, unknown>;
      } catch {
        // Fallback: empty object schema
        parameters = { type: 'object', properties: {} };
      }
    }

    // Extract ui/resourceUri: registerAppTool from ext-apps sets both
    // _meta["ui/resourceUri"] and _meta.ui.resourceUri
    const meta = t._meta as Record<string, unknown> | undefined;
    const uiResourceUri =
      (meta?.['ui/resourceUri'] as string | undefined) ??
      ((meta?.ui as Record<string, unknown> | undefined)?.resourceUri as string | undefined);

    // Para tools com UI form (`_meta.ui.resourceUri`), remover `required` do
    // schema enviado ao LLM. Caso contrário, modelos como gpt-4o-mini se recusam
    // a invocar a tool com argumentos vazios (preferindo pedir os valores em
    // texto) — o que quebra o fluxo MCP Apps. Os campos continuam validados
    // server-side via Zod quando o form de fato submete os valores.
    if (uiResourceUri && parameters && typeof parameters === 'object') {
      const { required: _required, ...rest } = parameters as { required?: unknown };
      parameters = rest as Record<string, unknown>;
    }

    out.push({
      type: 'function',
      function: {
        name,
        description: t.description ?? '',
        parameters,
      },
      _ui_resource_uri: uiResourceUri,
    });
  }

  return out;
}
