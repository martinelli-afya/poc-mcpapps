import OpenAI from 'openai';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { config } from '../config.js';
import type { AuditLogger } from '../audit/logger.js';
import { buildOpenAiToolsCatalog } from './tools-catalog.js';

const SYSTEM_PROMPT =
  'Você é um assistente clínico. Quando o usuário pedir cálculos clínicos (CKD-EPI, ' +
  'TFG, eGFR), invoque a tool correspondente; o sistema renderizará um formulário ' +
  'interativo. Responda em português, conciso, sem auto-apresentação.';

export interface ChatRequestMessage {
  role: 'user' | 'assistant';
  content: string;
  tool_use_id?: string;
  tool_name?: string;
}

export interface ChatRequestToolResult {
  tool_use_id: string;
  tool_name: string;
  result: Record<string, unknown>;
}

export interface ChatRequestBody {
  messages: ChatRequestMessage[];
  tool_results?: ChatRequestToolResult[];
}

export interface ChatAssistantMessage {
  role: 'assistant';
  content: string;
  ui_resource_uri?: string;
  tool_use_id?: string;
  tool_name?: string;
}

export interface ChatResponseBody {
  assistant_message: ChatAssistantMessage;
}

/** OpenAI Chat Completions message (subset usado pelo orchestrator). */
type OpenAiMessage =
  | { role: 'system' | 'user'; content: string }
  | {
      role: 'assistant';
      content: string | null;
      tool_calls?: {
        id: string;
        type: 'function';
        function: { name: string; arguments: string };
      }[];
    }
  | { role: 'tool'; tool_call_id: string; content: string };

function buildApiMessages(
  msgs: ChatRequestMessage[],
  toolResults: ChatRequestToolResult[],
): OpenAiMessage[] {
  const out: OpenAiMessage[] = [{ role: 'system', content: SYSTEM_PROMPT }];

  for (const m of msgs) {
    if (m.role === 'assistant' && m.tool_use_id && m.tool_name) {
      out.push({
        role: 'assistant',
        content: m.content || null,
        tool_calls: [
          {
            id: m.tool_use_id,
            type: 'function',
            function: { name: m.tool_name, arguments: '{}' },
          },
        ],
      });

      const tr = toolResults.find((r) => r.tool_use_id === m.tool_use_id);
      if (tr) {
        out.push({
          role: 'tool',
          tool_call_id: tr.tool_use_id,
          content: JSON.stringify(tr.result),
        });
      }
    } else {
      out.push({ role: m.role, content: m.content });
    }
  }

  return out;
}

export function createChatHandler(deps: {
  mcp: McpServer;
  audit: AuditLogger;
  openai?: OpenAI;
}) {
  const client =
    deps.openai ??
    new OpenAI({
      apiKey: config.databricksToken,
      baseURL: config.databricksBaseUrl,
    });

  return async function handleChat(body: ChatRequestBody): Promise<ChatResponseBody> {
    const catalog = await buildOpenAiToolsCatalog(deps.mcp);
    const apiTools = catalog.map(({ type, function: fn }) => ({ type, function: fn }));
    const uiByName = new Map(
      catalog
        .filter((t) => t._ui_resource_uri)
        .map((t) => [t.function.name, t._ui_resource_uri!]),
    );

    const apiMessages = buildApiMessages(body.messages, body.tool_results ?? []);

    const resp = await client.chat.completions.create({
      model: config.databricksModel,
      max_tokens: 1024,
      tools: apiTools,
      messages: apiMessages as Parameters<typeof client.chat.completions.create>[0]['messages'],
    });

    const choice = resp.choices[0];
    const message = choice?.message;
    const textOut = message?.content ?? '';

    let uiResourceUri: string | undefined;
    let toolUseId: string | undefined;
    let toolName: string | undefined;
    for (const call of message?.tool_calls ?? []) {
      if (call.type !== 'function') continue;
      const ui = uiByName.get(call.function.name);
      if (ui) {
        uiResourceUri = ui;
        toolUseId = call.id;
        toolName = call.function.name;
        break;
      }
    }

    const assistant: ChatAssistantMessage = {
      role: 'assistant',
      content: (textOut ?? '').trim() || (uiResourceUri ? 'Abrindo formulário…' : ''),
      ...(uiResourceUri && { ui_resource_uri: uiResourceUri }),
      ...(toolUseId && { tool_use_id: toolUseId }),
      ...(toolName && { tool_name: toolName }),
    };

    await deps.audit.write({
      kind: 'chat_turn',
      user_messages: body.messages.length,
      tool_results_replayed: body.tool_results?.length ?? 0,
      assistant,
      finish_reason: choice?.finish_reason,
      usage: resp.usage,
    });

    return { assistant_message: assistant };
  };
}
