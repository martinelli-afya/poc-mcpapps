function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var: ${name}`);
  return v;
}

export const config = {
  databricksToken: required('DATABRICKS_TOKEN'),
  databricksBaseUrl: required('DATABRICKS_BASE_URL'),
  databricksModel: process.env.DATABRICKS_MODEL ?? 'databricks-claude-sonnet-4',
  port: Number(process.env.PORT ?? 3000),
  auditLogPath: process.env.AUDIT_LOG_PATH ?? './audit-logs/audit.ndjson',
};
