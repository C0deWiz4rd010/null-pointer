import { Filter } from 'pixi.js';
import { CRT_CURVATURE } from './crtMath';

const FRAGMENT = `
varying vec2 vTextureCoord;
uniform sampler2D uSampler;
uniform float uTime;
uniform vec2 uRes;
uniform float uCurve;

void main() {
  vec2 c = vTextureCoord * 2.0 - 1.0;
  float r2 = dot(c, c);
  c *= 1.0 + uCurve * r2;
  vec2 uv = c * 0.5 + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    gl_FragColor = vec4(0.0);
    return;
  }
  float ab = 0.0012 * (0.5 + r2);
  vec4 base = texture2D(uSampler, uv);
  float r = texture2D(uSampler, uv + vec2(ab, 0.0)).r;
  float b = texture2D(uSampler, uv - vec2(ab, 0.0)).b;
  float scan = 0.955 + 0.045 * sin(uv.y * uRes.y * 1.5707963);
  float flick = 1.0 + 0.010 * sin(uTime * 55.0);
  vec3 rgb = vec3(r, base.g, b) * scan * flick;
  gl_FragColor = vec4(min(rgb, vec3(base.a)), base.a);
}
`;

/** Creates the CRT post-process filter (scanlines, mild barrel distortion, chromatic aberration, flicker). */
export function createCrtFilter(width: number, height: number): Filter {
  return new Filter(undefined, FRAGMENT, {
    uTime: 0,
    uRes: [width, height],
    uCurve: CRT_CURVATURE,
  });
}
