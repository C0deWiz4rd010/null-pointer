// Draws the app icons from a rendered figure: node scripts/make-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const figure = readFileSync('src/assets/art/netfilter.webp').toString('base64');
// Maskable icons may be cropped to a circle, so their figure stays smaller.
const ICONS = [
  { path: 'public/favicon.png', size: 64, zoom: 1.5, radius: 0.24 },
  { path: 'public/icons/icon-192.png', size: 192, zoom: 1.32, radius: 0.22 },
  { path: 'public/icons/icon-512.png', size: 512, zoom: 1.32, radius: 0.22 },
  { path: 'public/icons/maskable-512.png', size: 512, zoom: 1, radius: 0 },
  { path: 'public/icons/apple-touch-icon.png', size: 180, zoom: 1.25, radius: 0 },
];

const browser = await chromium.launch(process.env.CI ? {} : { channel: 'chrome', args: ['--disable-gpu'] });
for (const { path, size, zoom, radius } of ICONS) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>
    body { margin: 0 }
    div { width: ${size}px; height: ${size}px; border-radius: ${size * radius}px; overflow: hidden; display: grid; place-items: center;
      background: radial-gradient(circle at 50% 35%, #7a5cc0, #38265a 60%, #1a0f2b); box-shadow: inset 0 0 0 ${size * 0.03}px ${radius ? '#d8a33f' : 'transparent'} }
    img { width: ${size * 0.8}px; transform: scale(${zoom}) translateY(-2%) }
  </style><div><img src="data:image/webp;base64,${figure}"></div>`);
  await page.locator('img').evaluate((img) => img.decode());
  writeFileSync(path, await page.screenshot({ omitBackground: true }));
  await page.close();
}
await browser.close();
