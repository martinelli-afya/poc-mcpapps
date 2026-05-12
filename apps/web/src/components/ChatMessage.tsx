import type { ChatMessage as ChatMsg } from '../chat/types.js';
import styles from '../styles/Chat.module.css';
import { ToolUiBlock } from './ToolUiBlock.js';
import { env } from '../env.js';

interface Props {
  message: ChatMsg;
  onToolResult(toolUseId: string, result: import('@mcp-forms/shared').CkdEpiResult): void;
}

export function ChatMessage({ message, onToolResult }: Props) {
  if (message.role === 'user') {
    return (
      <div data-testid="msg-user" className={`${styles.bubble} ${styles.user}`}>
        {message.content}
      </div>
    );
  }
  return (
    <div className={`${styles.bubble} ${styles.assistant}`} data-testid="msg-assistant">
      {message.content && <p style={{ margin: 0 }}>{message.content}</p>}
      {message.ui_resource_uri && message.tool_use_id && message.tool_name && (
        <ToolUiBlock
          toolName={message.tool_name}
          toolUseId={message.tool_use_id}
          resourceUri={message.ui_resource_uri}
          mcpUrl={message.mcp_url ?? env.mcpUrl}
          existingResult={message.tool_result}
          prefill={message.prefill}
          onResult={(r) => onToolResult(message.tool_use_id!, r)}
        />
      )}
    </div>
  );
}
