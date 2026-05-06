import { useState } from 'react';
import styles from '../styles/Chat.module.css';

interface Props {
  isWaiting: boolean;
  onSubmit(text: string): void;
}

export function ChatInput({ isWaiting, onSubmit }: Props) {
  const [text, setText] = useState('');

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || isWaiting) return;
    setText('');
    onSubmit(trimmed);
  }

  return (
    <form className={styles.inputRow} onSubmit={handleSubmit}>
      <input
        className={styles.input}
        type="text"
        placeholder="Digite uma mensagem…"
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={isWaiting}
        aria-label="mensagem"
      />
      <button className={styles.sendBtn} type="submit" disabled={isWaiting}>
        Enviar
      </button>
    </form>
  );
}
