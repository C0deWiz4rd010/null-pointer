/** Barrel distortion amount of the CRT shader (kept small so board clicks stay accurate). */
export const CRT_CURVATURE = 0.03;

/**
 * Maps a point on the (distorted) screen back to the undistorted scene, mirroring the shader,
 * so hex clicks stay accurate while the CRT filter is on.
 */
export function crtUnwarp(x: number, y: number, width: number, height: number, curve = CRT_CURVATURE): { x: number; y: number } {
  const cx = (x / width) * 2 - 1;
  const cy = (y / height) * 2 - 1;
  const k = 1 + curve * (cx * cx + cy * cy);
  return { x: ((cx * k + 1) / 2) * width, y: ((cy * k + 1) / 2) * height };
}
