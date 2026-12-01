import { defineConfig } from '@playwright/test';
// Expects `npm run dev` to be running (web 5173, api 4000). Uses the dev database in sandbox mode.
export default defineConfig({
  testDir: 'tests/e2e', timeout: 90_000, workers: 1, retries: 0,
  use: { baseURL: 'http://localhost:5173', headless: true, screenshot: 'only-on-failure' },
  webServer: { command: 'DATABASE_URL=postgresql://postgres:postgres@localhost:54329/glowleaf CLASSIFIER=stub ALLOW_SANDBOX=1 COMPOSER=off EMAIL_MODE=sandbox GMAIL_USER= GMAIL_APP_PASSWORD= npm run dev', url: 'http://localhost:5173', reuseExistingServer: true, timeout: 120_000 },
});
