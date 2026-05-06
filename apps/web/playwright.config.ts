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
        'PORT=3000 DATABRICKS_TOKEN=dapi-test ' +
        'DATABRICKS_BASE_URL=https://example.cloud.databricks.com/serving-endpoints ' +
        'DATABRICKS_MODEL=mock-model MOCK_LLM=1 ' +
        'bun --cwd ../server src/index.ts',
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
