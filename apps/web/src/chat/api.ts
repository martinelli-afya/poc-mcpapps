import { env } from '../env.js';
import type { ChatMessage, ChatState } from './types.js';

export interface ChatApiResponse {
  assistant_message: {
    role: 'assistant';
    content: string;
    ui_resource_uri?: string;
    mcp_url?: string;
    tool_use_id?: string;
    tool_name?: string;
    prefill?: Record<string, unknown>;
  };
}

export interface SendChatArgs {
  messages: ChatMessage[];
  pendingToolResults: ChatState['pendingToolResults'];
}

export async function sendChat({
  messages,
  pendingToolResults,
}: SendChatArgs): Promise<ChatApiResponse> {
  const body = {
    messages: messages.map((m) =>
      m.role === 'assistant'
        ? {
            role: 'assistant' as const,
            content: m.content,
            ...(m.tool_use_id && { tool_use_id: m.tool_use_id }),
            ...(m.tool_name && { tool_name: m.tool_name }),
          }
        : { role: 'user' as const, content: m.content },
    ),
    tool_results: Object.values(pendingToolResults).map(({ tool_use_id, result }) => ({
      tool_use_id,
      tool_name: 'calculate_ckd_epi',
      result,
    })),
  };

  const r = await fetch(env.chatUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    throw new Error(`/chat retornou ${r.status}: ${await r.text().catch(() => '')}`);
  }
  return (await r.json()) as ChatApiResponse;
}
