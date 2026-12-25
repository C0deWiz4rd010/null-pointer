import { Assets, MIPMAP_MODES, Texture } from 'pixi.js';
import { artNames, artUrl } from '../core/art';
import { ICONS } from '../ui/art/icons';

/** Size of the rendered pictures in hex radii, and the point that sits on the hex (0..1). See art/render_one.py, art/board.py. */
export const FRAME = {
  figure: { width: 2.4, anchorY: 1 - 0.62 / 2.7 },
  tile: { width: 1.9, anchorY: 0.4899 },
  board: { width: 27, height: 15.5, anchorY: 0.5145 },
} as const;

const loaded = new Map<string, Texture>();
const heights = new Map<string, number>();

/** The circuit board of each act. They are the largest pictures by far, so only one is in memory. */
const BOARDS = ['board-userland', 'board-heap', 'board-ring0'] as const;

/** Loads the board of an act (from 0). */
export async function loadBoard(act: number): Promise<Texture | undefined> {
  const url = artUrl(BOARDS[Math.min(act, BOARDS.length - 1)]);
  return url ? Assets.load<Texture>(url).catch(() => undefined) : undefined;
}

/** Frees the board of an act that is no longer shown. */
export function dropBoard(act: number): void {
  const url = artUrl(BOARDS[Math.min(act, BOARDS.length - 1)]);
  if (url) void Assets.unload(url);
}

/** Loads every picture but the boards. A missing one leaves a gap that the callers can live with. */
export async function loadTextures(): Promise<void> {
  // Icons are ready before they are needed: the first one of a kind would pop up as an empty disc.
  for (const name of Object.keys(ICONS) as Array<keyof typeof ICONS>) iconTexture(name);
  await Promise.all(artNames.filter((name) => !name.startsWith('board-')).map(async (name) => {
    try {
      const texture = await Assets.load<Texture>(artUrl(name) as string);
      texture.baseTexture.mipmap = MIPMAP_MODES.ON;
      loaded.set(name, texture);
    } catch {
      console.warn(`Picture ${name} could not be loaded.`);
    }
  }));
}

export const artTexture = (name: string): Texture | undefined => loaded.get(name);

/** How far a figure rises above its hex, in hex radii. */
export function figureHeight(name: string): number {
  const known = heights.get(name);
  if (known !== undefined) return known;
  const source = (loaded.get(name)?.baseTexture.resource as { source?: CanvasImageSource } | undefined)?.source;
  const [w, h] = [48, 54]; // 20 pixels per hex radius
  const ctx = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true });
  if (!source || !ctx) return 1.5;
  ctx.drawImage(source, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  let row = 0;
  while (row < h && !Array.from({ length: w }, (_, x) => data[(row * w + x) * 4 + 3]).some((alpha) => alpha > 90)) row += 1;
  const height = (h * FRAME.figure.anchorY - row) / 20;
  heights.set(name, height);
  return height;
}

const icons = new Map<string, Texture>();

/** An icon of the page as a white texture (tint it). */
export function iconTexture(name: keyof typeof ICONS): Texture {
  const known = icons.get(name);
  if (known) return known;
  // Bare paper has to be cut out here, so it becomes black and the picture is used as a mask by brightness.
  const paths = ICONS[name].map((stroke) => {
    const colour = stroke[0].toLowerCase() === 'p' ? '#000' : '#fff';
    const paint = /[A-Z]/.test(stroke[0]) ? `fill="none" stroke="${colour}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"` : `fill="${colour}"`;
    return `<path ${paint} d="${stroke.slice(2)}"/>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24"><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">${paths}</mask><rect width="24" height="24" fill="#fff" mask="url(#m)"/></svg>`;
  const texture = Texture.from(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  icons.set(name, texture);
  return texture;
}
