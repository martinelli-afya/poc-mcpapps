function optional(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

export const config = {
  port: Number(optional('PORT', '3002')),
  auditLogPath: optional('AUDIT_LOG_PATH', './audit-logs/consultations.ndjson'),
  fixturePath: optional('FIXTURE_PATH', './fixtures/consultations.json'),
};
