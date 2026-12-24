import { defineConfig, devices } from '@playwright/test';

const CI = Boolean(process.env.CI);
// Not Vite's default 5173: another project's dev server may already be listening there.
const PORT = Number(process.env.E2E_PORT ?? 5273);
// Locally the installed Chrome is used (no browser download); CI installs Playwright's own Chromium.
const channel = CI ? undefined : 'chrome';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  retries: CI ? 1 : 0,
  reporter: CI ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}/null-pointer/`,
    locale: 'en-US',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel } },
    { name: 'mobile', use: { ...devices['Pixel 5'], channel } },
  ],
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/null-pointer/`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
