import { defineConfig, devices } from '@playwright/test';

const CI = Boolean(process.env.CI);
// Not Vite's default 5173: another project's dev server may already be listening there.
const PORT = Number(process.env.E2E_PORT ?? 5273);
const OUT = 'node_modules/.e2e';
// The installed Chrome is used everywhere; GitHub's runners bring it along.
const channel = 'chrome';
// Every frame is drawn on the processor: fewer pixels, more patience, and on GitHub's small runners one test at a time.
const cheap = { deviceScaleFactor: 1 };

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: true,
  workers: CI ? 1 : 6,
  retries: CI ? 1 : 0,
  reporter: CI ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
  // One set of pictures for every system; see e2e/pictures.spec.ts.
  snapshotPathTemplate: '{testDir}/pictures/{projectName}-{arg}{ext}',
  use: {
    // The offline worker would answer instead of the server; e2e/offline.spec.ts lets it in.
    serviceWorkers: 'block',
    baseURL: `http://localhost:${PORT}/null-pointer/`,
    locale: 'en-US',
    trace: 'retain-on-failure',
    // Drawn on the processor: the same picture on every machine, and no graphics driver has to cope with a dozen browsers.
    launchOptions: { args: ['--disable-gpu'] },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], ...cheap, channel } },
    { name: 'mobile', use: { ...devices['Pixel 5'], ...cheap, channel } },
  ],
  webServer: {
    // The real build with one addition: the tests can reach into the running game (see src/main.ts).
    command: `npx vite build --mode e2e --outDir ${OUT} --emptyOutDir && npx vite preview --outDir ${OUT} --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/null-pointer/`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
