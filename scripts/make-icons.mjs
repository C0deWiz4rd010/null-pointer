// Generates the PWA icons (no image libraries needed): node scripts/make-icons.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');

// ── Minimal PNG encoder ──────────────────────────────────────────────────────

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(size, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ── Drawing: neon hex with the player marker "<>" ────────────────────────────

const BG = [6, 14, 24];
const GREEN = [0, 255, 136];
const CYAN = [0, 229, 255];

/** Signed distance to a pointy-top regular hexagon with circumradius r. */
function hexDistance(x, y, r) {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  // Pointy-top: flat sides left/right.
  const inner = (Math.sqrt(3) / 2) * r;
  return Math.max(ax - inner, ax * 0.5 + ay * (Math.sqrt(3) / 2) - inner);
}

const mix = (a, b, t) => a + (b - a) * t;

function shade(u, v, scale) {
  // u, v in [-1, 1]; scale shrinks the artwork (maskable icons need a safe zone).
  const x = u / scale;
  const y = v / scale;

  let r = BG[0];
  let g = BG[1];
  let b = BG[2];

  // Soft vignette glow in the middle.
  const dist = Math.hypot(x, y);
  const glow = Math.max(0, 1 - dist * 1.1) ** 2 * 0.22;
  r = mix(r, GREEN[0], glow);
  g = mix(g, GREEN[1], glow);
  b = mix(b, GREEN[2], glow);

  // Outer hex ring.
  const ring = Math.abs(hexDistance(x, y, 0.82) + 0.0);
  const ringAlpha = Math.max(0, 1 - ring / 0.035) + Math.max(0, 1 - ring / 0.16) * 0.25;
  r = mix(r, CYAN[0], Math.min(1, ringAlpha));
  g = mix(g, CYAN[1], Math.min(1, ringAlpha));
  b = mix(b, CYAN[2], Math.min(1, ringAlpha));

  // Inner hex ring.
  const ring2 = Math.abs(hexDistance(x, y, 0.62));
  const ring2Alpha = Math.max(0, 1 - ring2 / 0.02) * 0.55;
  r = mix(r, CYAN[0], ring2Alpha);
  g = mix(g, CYAN[1], ring2Alpha);
  b = mix(b, CYAN[2], ring2Alpha);

  // Diamond (the "<>" player marker): outline plus fill.
  const diamond = Math.abs(x) + Math.abs(y);
  const outline = Math.max(0, 1 - Math.abs(diamond - 0.42) / 0.045);
  const fill = diamond < 0.42 ? 0.14 : 0;
  const markerGlow = Math.max(0, 1 - Math.abs(diamond - 0.42) / 0.24) * 0.3;
  const m = Math.min(1, outline + fill + markerGlow);
  r = mix(r, GREEN[0], m);
  g = mix(g, GREEN[1], m);
  b = mix(b, GREEN[2], m);

  // Centre dot.
  const dot = Math.max(0, 1 - dist / 0.07);
  r = mix(r, 255, dot);
  g = mix(g, 255, dot);
  b = mix(b, 255, dot);

  return [r, g, b];
}

function render(size, { scale, rounded }) {
  const buf = Buffer.alloc(size * size * 4);
  const samples = 3; // 3x3 supersampling
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const u = ((px + (sx + 0.5) / samples) / size) * 2 - 1;
          const v = ((py + (sy + 0.5) / samples) / size) * 2 - 1;
          const c = shade(u, v, scale);
          r += c[0]; g += c[1]; b += c[2];
        }
      }
      const n = samples * samples;
      const i = (py * size + px) * 4;
      buf[i] = Math.round(r / n);
      buf[i + 1] = Math.round(g / n);
      buf[i + 2] = Math.round(b / n);
      // Rounded corners for the "any" icons; maskable icons stay full-bleed.
      let alpha = 255;
      if (rounded) {
        const cx = Math.abs((px + 0.5) / size * 2 - 1);
        const cy = Math.abs((py + 0.5) / size * 2 - 1);
        const radius = 0.18;
        const dx = Math.max(0, cx - (1 - radius));
        const dy = Math.max(0, cy - (1 - radius));
        alpha = Math.hypot(dx, dy) > radius ? 0 : 255;
      }
      buf[i + 3] = alpha;
    }
  }
  return encodePng(size, buf);
}

mkdirSync(join(root, 'icons'), { recursive: true });
const outputs = [
  ['icons/icon-192.png', 192, { scale: 1, rounded: true }],
  ['icons/icon-512.png', 512, { scale: 1, rounded: true }],
  ['icons/maskable-512.png', 512, { scale: 0.74, rounded: false }],
  ['icons/apple-touch-icon.png', 180, { scale: 0.9, rounded: false }],
  ['favicon.png', 64, { scale: 1, rounded: true }],
];
for (const [file, size, options] of outputs) {
  writeFileSync(join(root, file), render(size, options));
  console.log('wrote', file);
}
