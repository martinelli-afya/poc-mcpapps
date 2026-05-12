import { mkdir, appendFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface AuditEntry {
  kind:
    | 'tool_call'
    | 'chat_turn'
    | 'error'
    | 'prefill_applied'
    | 'prefill_sanitize_failed';
  [key: string]: unknown;
}

export interface AuditLogger {
  write(entry: AuditEntry): Promise<void>;
  flush(): Promise<void>;
}

export interface AuditLoggerOptions {
  filePath: string;
}

export function createAuditLogger(opts: AuditLoggerOptions): AuditLogger {
  let pending: Promise<void> = Promise.resolve();

  const queue = (op: () => Promise<void>): Promise<void> => {
    pending = pending.then(op, op);
    return pending;
  };

  return {
    async write(entry) {
      await queue(async () => {
        await mkdir(dirname(opts.filePath), { recursive: true });
        const line =
          JSON.stringify({ timestamp: new Date().toISOString(), ...entry }) + '\n';
        await appendFile(opts.filePath, line, 'utf8');
      });
    },
    async flush() {
      await pending;
    },
  };
}
