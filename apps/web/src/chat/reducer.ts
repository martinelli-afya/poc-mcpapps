import type { ChatAction, ChatState, AssistantMessage } from './types.js';

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'user/submit':
      return {
        ...state,
        messages: [
          ...state.messages,
          { id: action.id, role: 'user', content: action.content },
        ],
        error: undefined,
      };

    case 'request/start':
      return { ...state, isWaiting: true, error: undefined };

    case 'request/success':
      return {
        ...state,
        isWaiting: false,
        messages: [...state.messages, action.assistant],
        pendingToolResults: {},
      };

    case 'request/error':
      return { ...state, isWaiting: false, error: action.message };

    case 'tool/result': {
      const idx = state.messages.findIndex(
        (m): m is AssistantMessage =>
          m.role === 'assistant' && m.tool_use_id === action.tool_use_id,
      );
      if (idx < 0) return state;
      const target = state.messages[idx] as AssistantMessage;
      const updated: AssistantMessage = { ...target, tool_result: action.result };
      const newMessages = state.messages.slice();
      newMessages[idx] = updated;
      return {
        ...state,
        messages: newMessages,
        pendingToolResults: {
          ...state.pendingToolResults,
          [action.tool_use_id]: {
            tool_use_id: action.tool_use_id,
            result: action.result,
          },
        },
      };
    }
  }
}
