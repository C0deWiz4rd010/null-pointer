/** Rendered pictures (see art/ for the Blender scenes), by file name without extension. */
const files = import.meta.glob<string>('../assets/art/*.webp', { eager: true, query: '?url', import: 'default' });
const urls = new Map(Object.entries(files).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -'.webp'.length), url]));

export const artNames: readonly string[] = [...urls.keys()];

export const artUrl = (name: string): string | undefined => urls.get(name);
