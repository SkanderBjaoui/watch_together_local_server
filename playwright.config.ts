import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.ts',
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: 'list',
  use: { baseURL: 'http://localhost:4000', trace: 'retain-on-failure' },
  webServer: {
    // Builds, then runs the real app against a throwaway database and storage folder.
    command: 'npx tsx e2e/start-sandbox.ts',
    url: 'http://127.0.0.1:4000/api/health',
    reuseExistingServer: false,
    timeout: 300_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
