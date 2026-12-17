import { defineConfig, devices } from '@playwright/test';

// Ports differ from dev defaults so E2E can run next to a dev stack.
const API = 'http://127.0.0.1:4100';

export default defineConfig({
  testDir: 'tests',
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  reporter: [['list']],
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 860 } } }],
  webServer: [
    { command: 'node api-server.mjs', url: `${API}/health`, env: { E2E_FAKE_VENDORS: '1' }, reuseExistingServer: false, stdout: 'pipe' },
    {
      command: 'pnpm --filter @payvo/web-admin exec next start -p 3101',
      url: 'http://localhost:3101/login',
      env: { API_URL: API, APP_HOST: 'admin.payvo.io' },
      reuseExistingServer: false,
    },
    {
      command: 'pnpm --filter @payvo/web-merchant exec next start -p 3102',
      url: 'http://localhost:3102/login',
      env: { API_URL: API, APP_HOST: 'merchant.payvo.io' },
      reuseExistingServer: false,
    },
    {
      command: 'pnpm --filter @payvo/web-checkout exec next start -p 3103',
      url: 'http://localhost:3103/',
      env: { API_URL: API },
      reuseExistingServer: false,
    },
    {
      command: 'pnpm --filter @payvo/web-docs exec next start -p 3104',
      url: 'http://localhost:3104/healthz',
      reuseExistingServer: false,
    },
  ],
});
