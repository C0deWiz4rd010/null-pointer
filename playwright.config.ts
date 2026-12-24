import { defineConfig, devices } from '@playwright/test';

const CI = Boolean(process.env.CI);
// Not Vite's default 5173: another project's dev server may already be listening there.
const PORT = Number(process.env.E2E_PORT ?? 5273);
// The installed Chrome is used everywhere; GitHub's runners bring it along.
const channel = 'chrome';
// The runners have no graphics card and draw every frame on the processor: one test at a time, fewer pixels, more patience.
const cheap = CI ? { deviceScaleFactor: 1 } : {};

export default defineConfig({
  testDir: 'e2e',
  timeout: CI ? 120_000 : 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: CI ? 1 : undefined,
  retries: CI ? 1 : 0,
  reporter: CI ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}/null-pointer/`,
    locale: 'en-US',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], ...cheap, channel } },
    { name: 'mobile', use: { ...devices['Pixel 5'], ...cheap, channel } },
  ],
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/null-pointer/`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
