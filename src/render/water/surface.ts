import type { TextureSource } from 'pixi.js';
import { crestTexture, gustTexture, rippleTexture, swellTexture } from '../waterMotion';
import type { WaterFrame, WaterPart } from './parts';

/**
 * What moves on the still water, as waterMotion.ts had it in layers of its own: the ripples that
 * drift in a calm, the fine crests and the long swells that lie across the wind and run down it,
 * and the dark patches of the gusts. The swells fall behind in the shallows (`w.lag`), so they turn
 * to meet the shore they run at. Each keeps its own place as the wind changes and as the view
 * moves: where a picture lies is carried along at the middle of the view.
 */
/** Ground px a tile side spans on the ground plane the wind's pictures are painted for. */
const TILE_GROUND = 32 * Math.SQRT2;
/** Tiles a picture spans along the wind and across it: the crests, the swells, the gusts. */
const CREST = [512 / TILE_GROUND, 1024 / TILE_GROUND],
  SWELL = [256 / TILE_GROUND, 1024 / TILE_GROUND],
  GUST = [1024 / TILE_GROUND, 1024 / TILE_GROUND];
/** World px a repeat of the ripples spans. */
const RIPPLE = [384, 192];
/** Each layer of ripples: px a second downwind and across the wind. */
const DRIFTS = [
  [2.4, 0.5],
  [1.3, -0.6],
];

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const wrap = (v: number, n: number) => v - Math.floor(v / n) * n;

/** Where the pictures lie: at the middle of the view, along the wind and across it, in tiles. */
const mid = { x: 0, y: 0, across: 0, swell: 0, crest: 0, gust: 0 };
const drifted = [0, 0, 0, 0];

function run(frame: WaterFrame) {
  const { view, wind, dt } = frame,
    s = wind.strength,
    { x: wx, y: wy } = wind.tile,
    cx = view.x + view.w / 2,
    cy = view.y + view.h / 2,
    x = cx / 64 + cy / 32,
    y = cy / 32 - cx / 64,
    along = (x - mid.x) * wx + (y - mid.y) * wy;
  mid.across += (y - mid.y) * wx - (x - mid.x) * wy;
  // a tile downwind every so many seconds: the crests slower than the swells, the gusts fastest
  mid.swell += along - dt * ((1.3 + 1.1 * s) / (3.4 + 1.2 * s));
  mid.crest += along - dt * (0.08 + 0.14 * s);
  mid.gust += along - (dt * (40 + 200 * s) * 0.7) / TILE_GROUND;
  mid.x = x;
  mid.y = y;
  const sx = wx - wy,
    sy = wx + wy,
    l = Math.hypot(sx, sy) || 1;
  for (let k = 0; k < 2; k++) {
    const [down, side] = DRIFTS[k];
    drifted[k * 2] += (dt * (down * sx - side * sy)) / l;
    drifted[k * 2 + 1] += (dt * (down * sy + side * sx) * 0.5) / l;
  }
}

export const surface: WaterPart = {
  name: 'surface',
  uniforms: () => ({
    uSurfaceMid: { value: new Float32Array(2), type: 'vec2<f32>' },
    // across, then the swells', the crests' and the gusts' place along the wind
    uSurfaceAt: { value: new Float32Array(4), type: 'vec4<f32>' },
    uSurfaceDrift: { value: new Float32Array(4), type: 'vec4<f32>' },
    // how strong: ripples, crests, swells, gusts
    uSurfaceShare: { value: new Float32Array(4), type: 'vec4<f32>' },
  }),
  textures() {
    const out: Record<string, TextureSource> = {};
    for (const [name, made] of [
      ['uSurfaceRipple', rippleTexture()],
      ['uSurfaceCrest', crestTexture()],
      ['uSurfaceSwell', swellTexture()],
      ['uSurfaceGust', gustTexture()],
    ] as const) {
      if (!made) throw Error(`the water's picture ${name} could not be painted`);
      made.source.addressMode = 'repeat';
      made.source.autoGenerateMipmaps = true;
      out[name] = made.source;
    }
    return out;
  },
  update(frame, u) {
    run(frame);
    const s = frame.wind.strength,
      blown = smooth(s / 0.2),
      middle = u.uSurfaceMid as Float32Array,
      at = u.uSurfaceAt as Float32Array,
      drift = u.uSurfaceDrift as Float32Array,
      share = u.uSurfaceShare as Float32Array;
    middle[0] = mid.x;
    middle[1] = mid.y;
    at[0] = wrap(mid.across, 1024 / TILE_GROUND);
    at[1] = wrap(mid.swell, SWELL[0]);
    at[2] = wrap(mid.crest, CREST[0]);
    at[3] = wrap(mid.gust, GUST[0]);
    for (let k = 0; k < 2; k++) {
      const bob = 1.5 * Math.sin(frame.clock * 0.45 + (k ? 3.25 : 4.5));
      drift[k * 2] = wrap(drifted[k * 2], RIPPLE[0]);
      drift[k * 2 + 1] = wrap(drifted[k * 2 + 1], RIPPLE[1]) + bob;
    }
    share[0] = (1 - 0.8 * blown) * frame.life;
    share[1] = blown * (0.5 + 0.3 * s) * frame.life;
    share[2] = blown * (0.4 + 0.3 * s) * frame.life;
    share[3] = blown * (0.05 + 0.06 * s);
  },
  glsl: `
void surface(inout Water w) {
  float open = w.wet * (1.0 - w.river) * near01(0.02, 0.35, w.shore) * (1.0 - 0.8 * w.calm);
  vec2 to = downwind(w.p - uSurfaceMid);
  vec2 rip = w.px / vec2(${RIPPLE[0]}.0, ${RIPPLE[1]}.0);
  vec4 one = texture(uSurfaceRipple, rip - uSurfaceDrift.xy / vec2(${RIPPLE[0]}.0, ${RIPPLE[1]}.0));
  vec4 two = texture(uSurfaceRipple,
    vec2(-1.0, 1.0) * (rip - uSurfaceDrift.zw / vec2(${RIPPLE[0]}.0, ${RIPPLE[1]}.0)));
  vec4 gust = texture(uSurfaceGust, vec2((to.y + uSurfaceAt.x) / ${GUST[1].toFixed(4)}, (to.x + uSurfaceAt.w) / ${GUST[0].toFixed(4)}));
  vec4 crest = texture(uSurfaceCrest, vec2((to.y + uSurfaceAt.x) / ${CREST[1].toFixed(4)}, (to.x + uSurfaceAt.z) / ${CREST[0].toFixed(4)}));
  vec4 swell = texture(uSurfaceSwell, vec2((to.y + uSurfaceAt.x) / ${SWELL[1].toFixed(4)}, (to.x + w.lag + uSurfaceAt.y) / ${SWELL[0].toFixed(4)}));
  if (open <= 0.0) return;
  float a = w.alpha;
  layTexel(w, one, uSurfaceShare.x * 0.9 * open);
  layTexel(w, two, uSurfaceShare.x * 0.65 * open);
  layTexel(w, gust, uSurfaceShare.w * open);
  layTexel(w, crest, uSurfaceShare.y * open);
  layTexel(w, swell, uSurfaceShare.z * open);
  w.alpha = max(a, w.alpha);
}`,
};
