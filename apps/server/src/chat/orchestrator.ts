import OpenAI from 'openai';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { config } from '../config.js';
import type { AuditLogger } from '../audit/logger.js';
import { buildOpenAiToolsCatalog } from './tools-catalog.js';

const SYSTEM_PROMPT =
  'Você é um assistente clínico. Quando o usuário pedir cálculos clínicos (CKD-EPI, ' +
  'TFG, eGFR), invoque a tool correspondente; o sistema renderizará um formulário ' +
  'interativo. Responda em português, conciso, sem auto-apresentação.';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  ui_resource_uri?: string;
  tool_use_id?: string;
  tool_name?: string;
  tool_result?: unknown;
}

export interface ChatRequestBody {
  messages: { role: 'user' | 'assistant'; content: string; tool_result?: unknown }[];
}

export interface ChatResponseBody {
  assistant_message: ChatMessage;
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

    const apiMessages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
      { role: 'system', content: SYSTEM_PROMPT },
      ...body.messages.map((m) => ({ role: m.role, content: m.content })),
    ];

    const resp = await client.chat.completions.create({
      model: config.databricksModel,
      max_tokens: 1024,
      tools: apiTools as OpenAI.Chat.Completions.ChatCompletionTool[],
      messages: apiMessages,
    });

    const choice = resp.choices[0];
    const message = choice?.message;
    const textOut = message?.content ?? '';

    let uiResourceUri: string | undefined;
    let toolUseId: string | undefined;
    let toolName: string | undefined;
    const toolCalls = message?.tool_calls ?? [];
    for (const call of toolCalls) {
      if (call.type !== 'function') continue;
      const ui = uiByName.get(call.function.name);
      if (ui) {
        uiResourceUri = ui;
        toolUseId = call.id;
        toolName = call.function.name;
        break;
      }
      // Tools sem _meta.ui.resourceUri seriam executadas aqui no futuro.
    }

    const assistant: ChatMessage = {
      role: 'assistant',
      content: (textOut ?? '').trim() || (uiResourceUri ? 'Abrindo formulário…' : ''),
      ...(uiResourceUri && { ui_resource_uri: uiResourceUri }),
      ...(toolUseId && { tool_use_id: toolUseId }),
      ...(toolName && { tool_name: toolName }),
    };

    await deps.audit.write({
      kind: 'chat_turn',
      user_messages: body.messages.length,
      assistant,
      finish_reason: choice?.finish_reason,
      usage: resp.usage,
    });

    return { assistant_message: assistant };
  };
}
