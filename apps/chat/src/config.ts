function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var: ${name}`);
  return v;
}

function optional(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

export const config = {
  databricksToken: required('DATABRICKS_TOKEN'),
  databricksBaseUrl: required('DATABRICKS_BASE_URL'),
  databricksModel: optional('DATABRICKS_MODEL', 'databricks-claude-sonnet-4'),
  port: Number(optional('PORT', '3000')),
  maxToolCallsPerTurn: Number(optional('MAX_TOOL_CALLS_PER_TURN', '5')),
  mcpEndpoints: optional('MCP_ENDPOINTS', ''),
  auditLogPath: optional('AUDIT_LOG_PATH', './audit-logs/chat.ndjson'),
};
