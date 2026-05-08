export interface McpEndpointConfig {
  namespace: string;
  url: string;
}

export function parseMcpEndpoints(raw: string): McpEndpointConfig[] {
  const items = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const seen = new Set<string>();
  const out: McpEndpointConfig[] = [];

  for (const item of items) {
    const eq = item.indexOf('=');
    if (eq < 0) {
      throw new Error(`Bad MCP_ENDPOINTS entry: "${item}" — expected ns=url`);
    }
    const namespace = item.slice(0, eq).trim();
    const url = item.slice(eq + 1).trim();
    if (!namespace || !url) {
      throw new Error(`Bad MCP_ENDPOINTS entry: "${item}" — empty side`);
    }
    if (seen.has(namespace)) {
      throw new Error(`Duplicate namespace in MCP_ENDPOINTS: "${namespace}"`);
    }
    seen.add(namespace);
    out.push({ namespace, url });
  }

  return out;
}
