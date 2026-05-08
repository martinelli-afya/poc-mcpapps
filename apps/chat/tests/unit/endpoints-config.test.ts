import { describe, expect, test } from 'bun:test';
import { parseMcpEndpoints } from '../../src/mcp/endpoints-config.js';

describe('parseMcpEndpoints', () => {
  test('parses comma-separated namespace=url pairs', () => {
    const result = parseMcpEndpoints(
      'forms=http://localhost:3001/mcp,consultations=http://localhost:3002/mcp',
    );
    expect(result).toEqual([
      { namespace: 'forms', url: 'http://localhost:3001/mcp' },
      { namespace: 'consultations', url: 'http://localhost:3002/mcp' },
    ]);
  });

  test('empty string returns empty array', () => {
    expect(parseMcpEndpoints('')).toEqual([]);
  });

  test('trims whitespace around items and pairs', () => {
    expect(parseMcpEndpoints(' a = http://x , b = http://y ')).toEqual([
      { namespace: 'a', url: 'http://x' },
      { namespace: 'b', url: 'http://y' },
    ]);
  });

  test('rejects malformed pair without =', () => {
    expect(() => parseMcpEndpoints('foo')).toThrow(/expected ns=url/i);
  });

  test('rejects duplicate namespace', () => {
    expect(() =>
      parseMcpEndpoints('forms=http://a,forms=http://b'),
    ).toThrow(/duplicate namespace/i);
  });
});
