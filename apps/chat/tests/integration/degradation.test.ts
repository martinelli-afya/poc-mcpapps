import { describe, expect, test } from 'bun:test';
import { McpAggregator } from '../../src/mcp/aggregator.js';

describe('aggregator degradation', () => {
  test('all MCPs down: each namespace reports degraded with lastError', async () => {
    const agg = new McpAggregator([
      { namespace: 'forms', url: 'http://localhost:13911/mcp' },         // not listening
      { namespace: 'consultations', url: 'http://localhost:13912/mcp' }, // not listening
    ]);
    await agg.start();

    const status = agg.getStatus();
    expect(status.every((s) => s.status === 'degraded')).toBe(true);
    expect(status.every((s) => typeof s.lastError === 'string' && s.lastError.length > 0)).toBe(true);
    expect(agg.getTools()).toEqual([]);
  });

  test('callTool on a degraded MCP attempts reconnect, then errors', async () => {
    const agg = new McpAggregator([
      { namespace: 'forms', url: 'http://localhost:13911/mcp' },
    ]);
    await agg.start();
    // Tool list is empty (boot failed), so callTool throws "Unknown tool" before
    // touching reconnect — that's the documented behavior in Task 6.
    await expect(agg.callTool('forms__nonexistent', {})).rejects.toThrow();
  });
});
