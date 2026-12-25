import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { COLOR } from '../src/renderer/theme';

type Rgb = [number, number, number];
const css = readFileSync('src/styles.css', 'utf8');
const variable = (name: string): Rgb => {
  const hex = new RegExp(`--${name}: #([0-9a-f]{6})`).exec(css)?.[1];
  if (!hex) throw new Error(`--${name} is missing`);
  return rgb(parseInt(hex, 16));
};
const rgb = (n: number): Rgb => [(n >> 16) & 255, (n >> 8) & 255, n & 255];
const linear = (c: Rgb): Rgb => c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as Rgb;
const times = (m: number[][], v: Rgb): Rgb => m.map((row) => row.reduce((s, x, i) => s + x * v[i], 0)) as Rgb;

/** How people without one kind of cone see linear RGB (Machado, Oliveira and Fernandes, 2009). */
const SIGHT: Record<string, number[][]> = {
  full: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};

function lab(c: Rgb, sight: string): Rgb {
  const seen = times(SIGHT[sight], linear(c)).map((v) => Math.min(1, Math.max(0, v))) as Rgb;
  const [x, y, z] = times([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]], seen);
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const [a, b, d] = [f(x / 0.9505), f(y), f(z / 1.089)];
  return [116 * b - 16, 500 * (a - b), 200 * (b - d)];
}
const distance = (a: Rgb, b: Rgb, sight: string) => Math.hypot(...lab(a, sight).map((v, i) => v - lab(b, sight)[i]));

const light = (c: Rgb) => { const [r, g, b] = linear(c); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: Rgb, b: Rgb) => { const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

describe('colours', () => {
  test('the page and the scene use the same ones', () => {
    for (const [name, key] of [['mint', 'mint'], ['danger', 'danger'], ['gold', 'gold'], ['gold-light', 'goldLight'], ['silk', 'silk'], ['ground', 'ground']] as const) expect(variable(name), name).toEqual(rgb(COLOR[key]));
  });

  test.each(Object.keys(SIGHT))('what helps and what hurts stay apart: %s', (sight) => {
    const pairs: Array<[keyof typeof COLOR, keyof typeof COLOR]> = [['danger', 'mint'], ['danger', 'goldLight'], ['danger', 'blocked'], ['danger', 'silk'], ['mint', 'goldLight']];
    for (const [a, b] of pairs) expect(distance(rgb(COLOR[a]), rgb(COLOR[b]), sight), `${a} / ${b}`).toBeGreaterThan(20);
  });

  test('text can be read on everything it stands on', () => {
    const on: Array<[string, string, number]> = [
      ['silk', 'mask', 4.5], ['silk', 'mask-2', 4.5], ['silk', 'mask-3', 4.5], ['muted', 'ground', 4.5], ['muted', 'mask', 4.5], ['muted', 'mask-2', 4.5],
      ['mint', 'ground', 4.5], ['mint', 'mask', 4.5], ['gold-light', 'ground', 4.5], ['gold-light', 'mask-2', 4.5],
      ['ink', 'manila', 4.5], ['ink', 'blue', 4.5], ['ink', 'salmon', 4.5], ['ink-soft', 'manila', 4.5], ['ink', 'gold', 4.5], ['danger-dark', 'manila', 4.5],
    ];
    for (const [text, ground, least] of on) expect(contrast(variable(text), variable(ground)), `${text} on ${ground}`).toBeGreaterThanOrEqual(least);
  });
});
