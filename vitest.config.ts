import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/globalSetup.ts'],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
    env: process.env.LIVE_GEMINI
      ? { CLASSIFIER: 'gemini', ALLOW_SANDBOX: '1', COMPOSER: 'off', EMAIL_MODE: 'sandbox', CLOCK_MODE: 'demo', GMAIL_USER: '', GMAIL_APP_PASSWORD: '', GEMINI_API_KEY: process.env.GEMINI_API_KEY ?? '', GEMINI_MODEL: process.env.GEMINI_MODEL ?? '' }
      : { CLASSIFIER: 'stub', ALLOW_SANDBOX: '1', COMPOSER: 'off', EMAIL_MODE: 'sandbox', CLOCK_MODE: 'demo', GMAIL_USER: '', GMAIL_APP_PASSWORD: '', GEMINI_API_KEY: '' },
  },
});
