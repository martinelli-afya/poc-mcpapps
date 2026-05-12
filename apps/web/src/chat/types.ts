import type { CkdEpiResult } from '@mcp-forms/shared';

export interface UserMessage {
  id: string;
  role: 'user';
  content: string;
}

export interface AssistantMessage {
  id: string;
  role: 'assistant';
  content: string;
  ui_resource_uri?: string;
  mcp_url?: string;
  tool_use_id?: string;
  tool_name?: string;
  /** Resultado do form, quando recebido. */
  tool_result?: CkdEpiResult;
  prefill?: Record<string, unknown>;
}

export type ChatMessage = UserMessage | AssistantMessage;

export interface ChatState {
  messages: ChatMessage[];
  /** Pendentes para enviar ao backend no próximo /chat. */
  pendingToolResults: Record<string, { tool_use_id: string; result: CkdEpiResult }>;
  isWaiting: boolean;
  /** Erro da última requisição, exibido inline. */
  error?: string;
}

export type ChatAction =
  | { type: 'user/submit'; id: string; content: string }
  | { type: 'request/start' }
  | { type: 'request/success'; assistant: AssistantMessage }
  | { type: 'request/error'; message: string }
  | {
      type: 'tool/result';
      tool_use_id: string;
      result: CkdEpiResult;
    };

export const initialChatState: ChatState = {
  messages: [],
  pendingToolResults: {},
  isWaiting: false,
};
