import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  fullyParallel: false,
  retries: 0,
  use: {
    baseURL: 'http://localhost:5174',
    trace: 'on-first-retry',
  },
  webServer: [
    {
      command:
        'cd ../mcp-forms && PORT=3001 MOCK_LLM=1 bun src/index.ts',
      url: 'http://localhost:3001/health',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command:
        'cd ../mcp-consultations && PORT=3002 bun src/index.ts',
      url: 'http://localhost:3002/health',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command:
        'cd ../chat && PORT=3000 ' +
        'MCP_ENDPOINTS=forms=http://localhost:3001/mcp,consultations=http://localhost:3002/mcp ' +
        'DATABRICKS_TOKEN=dapi-test ' +
        'DATABRICKS_BASE_URL=https://example.cloud.databricks.com/serving-endpoints ' +
        'MOCK_LLM=1 bun src/index.ts',
      url: 'http://localhost:3000/health',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: 'bun run dev',
      url: 'http://localhost:5174',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
  ],
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
