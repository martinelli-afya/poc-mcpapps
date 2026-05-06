import type { CkdEpiResult } from '@mcp-forms/shared';
import type { ChatMessage as ChatMsg } from '../chat/types.js';
import { ChatMessages } from './ChatMessages.js';
import { ChatInput } from './ChatInput.js';
import styles from '../styles/Chat.module.css';

interface Props {
  messages: ChatMsg[];
  isWaiting: boolean;
  error?: string;
  onSubmit(text: string): void;
  onToolResult(toolUseId: string, result: CkdEpiResult): void;
}

export function ChatLayout({
  messages,
  isWaiting,
  error,
  onSubmit,
  onToolResult,
}: Props) {
  return (
    <div className={styles.layout}>
      <ChatMessages
        messages={messages}
        isWaiting={isWaiting}
        onToolResult={onToolResult}
      />
      {error && (
        <div className={styles.error} data-testid="chat-error">
          {error}
        </div>
      )}
      <ChatInput isWaiting={isWaiting} onSubmit={onSubmit} />
    </div>
  );
}
