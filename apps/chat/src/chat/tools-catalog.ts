import type { AggregatedTool } from '../mcp/aggregator.js';

export interface OpenAiToolSpec {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
  _ui_resource_uri?: string;
  _mcp_url?: string;
}

export function buildOpenAiToolsCatalog(
  tools: AggregatedTool[],
): OpenAiToolSpec[] {
  return tools.map((t) => {
    let parameters = (t.inputSchema as Record<string, unknown> | undefined) ?? {
      type: 'object',
      properties: {},
    };
    // For UI tools, drop `required` so models invoke with empty args (existing
    // workaround documented in the original orchestrator).
    if (t.uiResourceUri && parameters && typeof parameters === 'object') {
      const { required: _required, ...rest } = parameters as {
        required?: unknown;
      };
      parameters = rest as Record<string, unknown>;
    }
    return {
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters,
      },
      _ui_resource_uri: t.uiResourceUri,
      _mcp_url: t.mcpUrl,
    };
  });
}
