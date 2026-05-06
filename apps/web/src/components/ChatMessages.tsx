import { useEffect, useRef } from 'react';
import type { CkdEpiResult } from '@mcp-forms/shared';
import type { ChatMessage as ChatMsg } from '../chat/types.js';
import { ChatMessage } from './ChatMessage.js';
import styles from '../styles/Chat.module.css';

interface Props {
  messages: ChatMsg[];
  isWaiting: boolean;
  onToolResult(toolUseId: string, result: CkdEpiResult): void;
}

export function ChatMessages({ messages, isWaiting, onToolResult }: Props) {
  const scrollerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollerRef.current?.scrollTo({ top: 1e9, behavior: 'smooth' });
  }, [messages.length, isWaiting]);

  return (
    <div className={styles.scroller} ref={scrollerRef}>
      {messages.map((m) => (
        <ChatMessage key={m.id} message={m} onToolResult={onToolResult} />
      ))}
      {isWaiting && (
        <div className={styles.systemHint} data-testid="waiting">
          assistente está pensando…
        </div>
      )}
    </div>
  );
}
