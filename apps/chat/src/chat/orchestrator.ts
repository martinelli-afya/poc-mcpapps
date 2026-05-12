import OpenAI from 'openai';
import type { AuditLogger } from '@mcp-forms/mcp-runtime';
import { config } from '../config.js';
import type { McpAggregator } from '../mcp/aggregator.js';
import { buildOpenAiToolsCatalog } from './tools-catalog.js';
import { sanitizePrefill } from './prefill-sanitizers.js';

const SYSTEM_PROMPT =
  'Você é um assistente clínico. Quando o usuário pedir um cálculo clínico ' +
  '(CKD-EPI, TFG, eGFR, clearance, função renal), você DEVE invocar a tool ' +
  'correspondente IMEDIATAMENTE — mesmo que ainda não tenha todos os valores. ' +
  'Nunca peça os valores em texto: o sistema renderiza automaticamente um ' +
  'formulário interativo quando você invoca a tool. Ao invocar uma tool de ' +
  'formulário, extraia do prompt do usuário todos os valores que conseguir ' +
  'identificar com confiança e passe-os como arguments — o formulário aceita ' +
  'pré-preenchimento parcial e o usuário pode complementar/corrigir. Omita ' +
  'campos sobre os quais você tem dúvida: nunca invente valores. Se nenhum ' +
  'valor for identificável, chame a tool com {} — também é correto. ' +
  'Quando o usuário pedir informações sobre consultas/atendimentos, invoque a ' +
  'tool de consulta correspondente diretamente. Em outras conversas, responda ' +
  'em português, conciso, sem auto-apresentação.';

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
  mcp_url?: string;
  tool_use_id?: string;
  tool_name?: string;
  /** Valores extraídos do prompt e saneados, para o form abrir pré-preenchido. */
  prefill?: Record<string, unknown>;
}

export interface ChatResponseBody {
  assistant_message: ChatAssistantMessage;
}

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

export interface ChatHandlerDeps {
  aggregator: McpAggregator;
  audit: AuditLogger;
  openai?: OpenAI;
}

export function createChatHandler(deps: ChatHandlerDeps) {
  const useMock = process.env.MOCK_LLM === '1';
  const client =
    (useMock ? buildMockOpenAI() : undefined) ??
    deps.openai ??
    new OpenAI({
      apiKey: config.databricksToken,
      baseURL: config.databricksBaseUrl,
    });

  return async function handleChat(
    body: ChatRequestBody,
  ): Promise<ChatResponseBody> {
    const tools = deps.aggregator.getTools();
    const catalog = buildOpenAiToolsCatalog(tools);
    const apiTools = catalog.map(({ type, function: fn }) => ({ type, function: fn }));
    const meta = new Map(
      catalog.map((t) => [
        t.function.name,
        { uiResourceUri: t._ui_resource_uri, mcpUrl: t._mcp_url },
      ]),
    );

    const apiMessages = buildApiMessages(body.messages, body.tool_results ?? []);

    let assistant: ChatAssistantMessage = { role: 'assistant', content: '' };
    let loops = 0;

    while (loops < config.maxToolCallsPerTurn) {
      loops++;
      const resp = await client.chat.completions.create({
        model: config.databricksModel,
        max_tokens: 1024,
        tools: apiTools,
        messages: apiMessages as Parameters<
          typeof client.chat.completions.create
        >[0]['messages'],
      });

      const choice = resp.choices[0];
      const message = choice?.message;

      // No tool calls → final assistant text.
      if (!message?.tool_calls || message.tool_calls.length === 0) {
        assistant = {
          role: 'assistant',
          content: (message?.content ?? '').trim(),
        };
        await deps.audit.write({
          kind: 'chat_turn',
          loops,
          finish_reason: choice?.finish_reason,
          assistant,
          usage: resp.usage,
        });
        return { assistant_message: assistant };
      }

      const call = message.tool_calls[0]!;
      if (call.type !== 'function') break;

      const m = meta.get(call.function.name);

      // UI tool — return metadata to web; caller will continue the turn after
      // the form submits.
      if (m?.uiResourceUri) {
        const raw = parseToolArgs(call.function.arguments);
        let prefill: Record<string, unknown> | undefined;
        if (Object.keys(raw).length > 0) {
          try {
            const sanitized = sanitizePrefill(call.function.name, raw);
            if (sanitized && Object.keys(sanitized).length > 0) {
              prefill = sanitized;
              const droppedFields = Object.keys(raw).filter(
                (k) => !(k in sanitized),
              );
              await deps.audit.write({
                kind: 'prefill_applied',
                tool: call.function.name,
                tool_use_id: call.id,
                raw,
                sanitized,
                dropped_fields: droppedFields,
              });
            }
          } catch (err) {
            await deps.audit.write({
              kind: 'prefill_sanitize_failed',
              tool: call.function.name,
              tool_use_id: call.id,
              raw,
              error: err instanceof Error ? err.message : String(err),
            });
            prefill = undefined;
          }
        }

        assistant = {
          role: 'assistant',
          content:
            (message.content ?? '').trim() || 'Abrindo formulário…',
          ui_resource_uri: m.uiResourceUri,
          mcp_url: m.mcpUrl,
          tool_use_id: call.id,
          tool_name: call.function.name,
          ...(prefill && { prefill }),
        };
        await deps.audit.write({
          kind: 'chat_turn',
          loops,
          finish_reason: 'ui_tool',
          assistant,
          usage: resp.usage,
        });
        return { assistant_message: assistant };
      }

      // Server-side tool — call MCP with 10s timeout, inject role:tool, loop.
      let toolContent: string;
      try {
        const result = await Promise.race([
          deps.aggregator.callTool(
            call.function.name,
            parseToolArgs(call.function.arguments),
          ),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('tool_timeout')), 10_000),
          ),
        ]);
        toolContent = JSON.stringify(result);
      } catch (err) {
        toolContent = JSON.stringify({
          error: err instanceof Error ? err.message : String(err),
        });
      }

      apiMessages.push({
        role: 'assistant',
        content: message.content ?? null,
        tool_calls: [
          {
            id: call.id,
            type: 'function',
            function: {
              name: call.function.name,
              arguments: call.function.arguments,
            },
          },
        ],
      });
      apiMessages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: toolContent,
      });

      await deps.audit.write({
        kind: 'tool_call',
        tool: call.function.name,
        loop: loops,
      });
    }

    // Hit MAX_TOOL_CALLS_PER_TURN.
    assistant = {
      role: 'assistant',
      content:
        'Não consegui completar o pedido nesta interação. Tente reformular.',
    };
    await deps.audit.write({
      kind: 'chat_turn',
      loops,
      finish_reason: 'aggregator_loop_limit',
      assistant,
    });
    return { assistant_message: assistant };
  };
}

function parseToolArgs(raw: string): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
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

          if (
            !hasToolMessage &&
            /ckd-?epi|tfg|egfr|cl[ae]arance|fun[cç][aã]o renal/i.test(lastText)
          ) {
            const args: Record<string, unknown> = {};
            // creatinina X[.,]Y mg/dL ou umol/L
            const creat = lastText.match(
              /creatinina[^\d-]*([0-9]+(?:[.,][0-9]+)?)\s*(mg\/dl|umol\/l|μmol\/l)?/i,
            );
            if (creat) {
              args.creatinine = Number(creat[1]!.replace(',', '.'));
              const unitRaw = (creat[2] ?? 'mg/dL').toLowerCase();
              args.creatinine_unit =
                unitRaw.startsWith('umol') || unitRaw.startsWith('μmol')
                  ? 'umol/L'
                  : 'mg/dL';
            }
            // idade: "58 anos" ou "idade 58"
            const age = lastText.match(/(?:idade[^\d]*|\b)(\d{1,3})\s*anos?/i);
            if (age) args.age = Number(age[1]);
            // sexo
            if (/\b(?:mulher|feminin[ao]|paciente do sexo feminino)\b/i.test(lastText))
              args.sex = 'F';
            else if (/\b(?:homem|masculin[ao]|paciente do sexo masculino)\b/i.test(lastText))
              args.sex = 'M';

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
                        function: {
                          name: 'forms__calculate_ckd_epi',
                          arguments: JSON.stringify(args),
                        },
                      },
                    ],
                  },
                },
              ],
              usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
            };
          }

          if (
            !hasToolMessage &&
            /consultas?|atendimento(s)?/i.test(lastText)
          ) {
            return {
              id: 'mock_chatcmpl_consults',
              object: 'chat.completion',
              created: 0,
              model: 'mock',
              choices: [
                {
                  index: 0,
                  finish_reason: 'tool_calls',
                  message: {
                    role: 'assistant',
                    content: null,
                    tool_calls: [
                      {
                        id: `tu_${Date.now()}`,
                        type: 'function',
                        function: {
                          name: 'consultations__list_patient_consultations',
                          arguments: JSON.stringify({ patient_id: 'p-100' }),
                        },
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
              if (parsed.egfr_rounded != null) {
                summary = `Resultado: TFG ${parsed.egfr_rounded} mL/min/1.73m² (estágio ${parsed.stage}, ${parsed.description}).`;
              } else if (parsed.structuredContent?.items != null) {
                const items = parsed.structuredContent.items as unknown[];
                summary = `Encontrei ${items.length} consulta(s) do paciente.`;
              }
            } catch {
              /* fall through */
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
