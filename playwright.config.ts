import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  testMatch: '*.e2e.ts',
  fullyParallel: true,
  // Tests get their own fresh server on 8001, never a running `npm run dev` (8000) that may have a stale config.
  use: { baseURL: 'http://localhost:8001' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
  ],
  webServer: [
    {
      command: 'node scripts/build.mjs --serve',
      env: { PORT: '8001' },
      url: 'http://localhost:8001/tests/fixtures/shared.html',
      reuseExistingServer: false,
    },
    {
      // The docs site as GitHub Pages serves it (_site/, with its own build), for tests/site.e2e.ts.
      command: 'node scripts/build.mjs --site --serve',
      env: { PORT: '8004' },
      url: 'http://localhost:8004/',
      reuseExistingServer: false,
    },
  ],
});
