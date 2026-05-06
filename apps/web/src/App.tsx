import { useCallback, useReducer } from 'react';
import type { CkdEpiResult } from '@mcp-forms/shared';
import { ChatLayout } from './components/ChatLayout.js';
import { sendChat } from './chat/api.js';
import { chatReducer } from './chat/reducer.js';
import { initialChatState } from './chat/types.js';
import styles from './styles/App.module.css';

let nextId = 0;
const makeId = (prefix: string) => `${prefix}_${++nextId}_${Date.now()}`;

export function App() {
  const [state, dispatch] = useReducer(chatReducer, initialChatState);

  const handleSubmit = useCallback(
    async (content: string) => {
      const id = makeId('u');
      dispatch({ type: 'user/submit', id, content });
      dispatch({ type: 'request/start' });
      try {
        const messagesAfter = [
          ...state.messages,
          { id, role: 'user' as const, content },
        ];
        const r = await sendChat({
          messages: messagesAfter,
          pendingToolResults: state.pendingToolResults,
        });
        dispatch({
          type: 'request/success',
          assistant: { id: makeId('a'), ...r.assistant_message },
        });
      } catch (err) {
        dispatch({ type: 'request/error', message: String(err) });
      }
    },
    [state.messages, state.pendingToolResults],
  );

  const handleToolResult = useCallback((toolUseId: string, result: CkdEpiResult) => {
    dispatch({ type: 'tool/result', tool_use_id: toolUseId, result });
  }, []);

  return (
    <main className={styles.root}>
      <h1 className={styles.title}>Chat clínico (POC)</h1>
      <p className={styles.subtitle}>
        Tente: <em>"calcular CKD-EPI"</em>.
      </p>
      <ChatLayout
        messages={state.messages}
        isWaiting={state.isWaiting}
        error={state.error}
        onSubmit={handleSubmit}
        onToolResult={handleToolResult}
      />
    </main>
  );
}
