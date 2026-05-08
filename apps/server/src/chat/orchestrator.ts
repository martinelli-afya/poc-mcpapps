import OpenAI from 'openai';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { config } from '../config.js';
import type { AuditLogger } from '@mcp-forms/mcp-runtime';
import { buildOpenAiToolsCatalog } from './tools-catalog.js';

const SYSTEM_PROMPT =
  'Você é um assistente clínico. Quando o usuário pedir um cálculo clínico ' +
  '(CKD-EPI, TFG, eGFR, clearance, função renal), você DEVE invocar a tool ' +
  'correspondente IMEDIATAMENTE — mesmo que ainda não tenha os valores. ' +
  'Nunca peça os valores em texto: o sistema renderiza automaticamente um ' +
  'formulário interativo quando você invoca a tool, e é nesse formulário que ' +
  'o usuário preenche os dados. Chamar a tool com argumentos vazios ({}) é o ' +
  'comportamento correto e esperado nessa situação. Em outras conversas, ' +
  'responda em português, conciso, sem auto-apresentação.';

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
  const useMock = process.env.MOCK_LLM === '1';
  const mockClient = useMock ? buildMockOpenAI() : undefined;
  const client =
    mockClient ??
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

function buildMockOpenAI(): OpenAI {
  return {
    chat: {
      completions: {
        create: async (args: { messages: OpenAiMessage[] }) => {
          const last = args.messages[args.messages.length - 1];
          const lastText =
            last && (last.role === 'user' || last.role === 'system')
              ? (last.content as string)
              : '';

          const hasToolMessage = args.messages.some((m) => m.role === 'tool');

          if (!hasToolMessage && /ckd-?epi|tfg|egfr|cl[ae]arance|fun[cç][aã]o renal/i.test(lastText)) {
            return {
              id: 'mock_chatcmpl_1',
              object: 'chat.completion',
              created: 0,
              model: 'mock',
              choices: [
                {
                  index: 0,
                  finish_reason: 'tool_calls',
                  message: {
                    role: 'assistant',
                    content: 'Vou abrir o formulário de CKD-EPI.',
                    tool_calls: [
                      {
                        id: `tu_${Date.now()}`,
                        type: 'function',
                        function: { name: 'calculate_ckd_epi', arguments: '{}' },
                      },
                    ],
                  },
                },
              ],
              usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
            };
          }

          const toolMsg = args.messages.find((m) => m.role === 'tool') as
            | { content: string }
            | undefined;
          let summary = '';
          if (toolMsg?.content) {
            try {
              const parsed = JSON.parse(toolMsg.content);
              summary = `Resultado: TFG ${parsed.egfr_rounded} mL/min/1.73m² (estágio ${parsed.stage}, ${parsed.description}).`;
            } catch {
              summary = 'Resultado registrado.';
            }
          }
          return {
            id: 'mock_chatcmpl_2',
            object: 'chat.completion',
            created: 0,
            model: 'mock',
            choices: [
              {
                index: 0,
                finish_reason: 'stop',
                message: {
                  role: 'assistant',
                  content: summary || 'Em que posso ajudar?',
                },
              },
            ],
            usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
          };
        },
      },
    },
  } as unknown as OpenAI;
}
