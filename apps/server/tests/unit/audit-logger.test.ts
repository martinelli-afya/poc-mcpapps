import { describe, expect, test, beforeEach, afterEach } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAuditLogger } from '../../src/audit/logger.js';

let dir: string;
let path: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mcp-forms-audit-'));
  path = join(dir, 'audit.ndjson');
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('createAuditLogger', () => {
  test('grava entrada NDJSON com timestamp ISO', async () => {
    const logger = createAuditLogger({ filePath: path });
    await logger.write({
      kind: 'tool_call',
      tool: 'calculate_ckd_epi',
      inputs: { creatinine: 1.4, age: 58, sex: 'M' },
      result: { egfr_rounded: 58 },
    });
    await logger.flush();
    const content = readFileSync(path, 'utf8');
    const lines = content.trim().split('\n');
    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0]!);
    expect(entry.kind).toBe('tool_call');
    expect(entry.tool).toBe('calculate_ckd_epi');
    expect(entry.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(entry.inputs.age).toBe(58);
    expect(entry.result.egfr_rounded).toBe(58);
  });

  test('appendiza múltiplas entradas mantendo ordem', async () => {
    const logger = createAuditLogger({ filePath: path });
    await logger.write({ kind: 'chat_turn', message: 'a' });
    await logger.write({ kind: 'chat_turn', message: 'b' });
    await logger.flush();
    const lines = readFileSync(path, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0]!).message).toBe('a');
    expect(JSON.parse(lines[1]!).message).toBe('b');
  });
});
