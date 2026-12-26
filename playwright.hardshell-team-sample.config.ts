import baseConfig from './playwright.config';
import { defineConfig } from '@playwright/test';

// The form depends on server flags, so each project needs its own dev server.
const modes = [
  { name: 'enabled', port: 4329, env: 'CONSULTATION_NATIVE_FORM_ENABLED=true PUBLIC_TURNSTILE_SITE_KEY=' },
  { name: 'disabled', port: 4330, env: 'CONSULTATION_NATIVE_FORM_ENABLED=false PUBLIC_TURNSTILE_SITE_KEY=' },
  { name: 'turnstile', port: 4331, env: 'CONSULTATION_NATIVE_FORM_ENABLED=true PUBLIC_TURNSTILE_SITE_KEY=test-site-key' },
];

export default defineConfig({
  ...baseConfig,
  testMatch: /hardshell-team-sample\.spec\.ts/,
  projects: modes.map(({ name, port }) => ({ name, use: { baseURL: `http://127.0.0.1:${port}` } })),
  webServer: modes.map(({ port, env }) => ({
    command: `${env} npm run dev -- --ignore-lock --host 127.0.0.1 --port ${port}`,
    url: `http://127.0.0.1:${port}/apps/hardshell/team-sample/`,
    reuseExistingServer: false,
    timeout: 120_000,
  })),
});
