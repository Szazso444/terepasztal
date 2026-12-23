import { BufferImageSource, type TextureSource } from 'pixi.js';
import { rippleTexture } from '../waterMotion';
import type { WaterFrame, WaterPart } from './parts';
import { SURFACE_SIZE, surfacePixels } from './surfacePaint';

/**
 * What moves on the still water: the ripples that drift in a calm, the small waves with their bright
 * crests and the long swells that lie across the wind and run down it, and the dark patches of the
 * gusts, each at its own speed (surfacePaint.ts has their picture). The swells fall behind in the shallows (`w.lag`), so they turn
 * to meet the shore they run at. Each keeps its own place as the wind changes and as the view
 * moves: where a picture lies is carried along at the middle of the view.
 */
/** Ground px a tile side spans on the ground plane the wind's pictures are painted for. */
const TILE_GROUND = 32 * Math.SQRT2;
/** Tiles the wind's picture spans, along the wind and across it. */
const SPAN = SURFACE_SIZE / TILE_GROUND;
/**
 * How each layer lies on the ground: turned off the wind, and how much finer than the picture. No
 * two run the same way, so the sea is no set of parallel rows.
 */
const layer = (turn: number, fine: number) => ({
  c: (Math.cos(turn) * fine) / SPAN,
  s: (Math.sin(turn) * fine) / SPAN,
});
const SWELL = layer(0.2, 1),
  CREST = layer(-0.17, 1.12),
  GUST = layer(0.6, 0.55);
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

/** Writes where layer `l` lies, `along` tiles down the wind, as a share of the picture. */
function place(l: ReturnType<typeof layer>, along: number, out: Float32Array, k: number) {
  out[k] = wrap(l.c * mid.across - l.s * along, 1);
  out[k + 1] = wrap(l.s * mid.across + l.c * along, 1);
}
const glslLayer = (l: ReturnType<typeof layer>) =>
  `mat2(${l.c.toFixed(6)}, ${l.s.toFixed(6)}, ${(-l.s).toFixed(6)}, ${l.c.toFixed(6)})`;

export const surface: WaterPart = {
  name: 'surface',
  uniforms: () => ({
    uSurfaceMid: { value: new Float32Array(2), type: 'vec2<f32>' },
    // where each layer of the picture lies: the swells and the crests, then the gusts
    uSurfaceAt: { value: new Float32Array(4), type: 'vec4<f32>' },
    uSurfaceGust: { value: new Float32Array(2), type: 'vec2<f32>' },
    uSurfaceDrift: { value: new Float32Array(4), type: 'vec4<f32>' },
    // how strong: ripples, crests, swells, gusts
    uSurfaceShare: { value: new Float32Array(4), type: 'vec4<f32>' },
  }),
  textures() {
    const out: Record<string, TextureSource> = {
      uSurfaceWaves: new BufferImageSource({
        resource: surfacePixels(),
        width: SURFACE_SIZE,
        height: SURFACE_SIZE,
        format: 'rgba8unorm',
        // the channels are numbers, not a colour with its alpha
        alphaMode: 'no-premultiply-alpha',
        scaleMode: 'linear',
        mipmapFilter: 'nearest',
        addressMode: 'repeat',
        autoGenerateMipmaps: true,
        autoGarbageCollect: false,
      }),
    };
    const ripple = rippleTexture();
    if (ripple) {
      ripple.source.addressMode = 'repeat';
      ripple.source.autoGenerateMipmaps = true;
      out.uSurfaceRipple = ripple.source;
    } else if (typeof document !== 'undefined')
      throw Error("the water's ripples could not be painted");
    return out;
  },
  update(frame, u) {
    run(frame);
    const s = frame.wind.strength,
      blown = smooth(s / 0.2),
      // a calm sea still breathes
      moved = 0.16 + 0.84 * blown,
      middle = u.uSurfaceMid as Float32Array,
      at = u.uSurfaceAt as Float32Array,
      drift = u.uSurfaceDrift as Float32Array,
      share = u.uSurfaceShare as Float32Array;
    middle[0] = mid.x;
    middle[1] = mid.y;
    place(SWELL, mid.swell, at, 0);
    place(CREST, mid.crest, at, 2);
    place(GUST, mid.gust, u.uSurfaceGust as Float32Array, 0);
    for (let k = 0; k < 2; k++) {
      const bob = 1.5 * Math.sin(frame.clock * 0.45 + (k ? 3.25 : 4.5));
      drift[k * 2] = wrap(drifted[k * 2], RIPPLE[0]);
      drift[k * 2 + 1] = wrap(drifted[k * 2 + 1], RIPPLE[1]) + bob;
    }
    share[0] = (1 - blown) * frame.life;
    share[1] = moved * (0.55 + 0.45 * s) * (0.35 + 0.65 * frame.life);
    // from afar their rows would be the first thing one sees
    const close = 0.6 + 0.4 * smooth((frame.zoom - 0.5) / 1);
    share[2] = moved * (0.5 + 0.5 * s) * (0.4 + 0.6 * frame.life) * close;
    share[3] = blown * (0.5 + 0.5 * s);
  },
  glsl: `
vec4 surfaceWaves(vec2 uv) {
  return textureLod(uSurfaceWaves, uv, max(0.0, 0.3 - log2(uZoom)));
}
void surfaceLook(in Water w) {
  vec2 to = downwind(w.p - uSurfaceMid).yx;
  surfaceSwell = surfaceWaves(${glslLayer(SWELL)} * (to + vec2(0.0, w.lag)) + uSurfaceAt.xy);
  surfaceCrest = surfaceWaves(${glslLayer(CREST)} * to + uSurfaceAt.zw);
}
void surface(inout Water w) {
  vec4 swell = surfaceSwell, crest = surfaceCrest;
  vec4 gust = surfaceWaves(${glslLayer(GUST)} * downwind(w.p - uSurfaceMid).yx + uSurfaceGust);
  vec4 one = vec4(0.0), two = vec4(0.0);
  if (uSurfaceShare.x > 0.0) {
    vec2 rip = w.px / vec2(${RIPPLE[0]}.0, ${RIPPLE[1]}.0);
    one = texture(uSurfaceRipple, rip - uSurfaceDrift.xy / vec2(${RIPPLE[0]}.0, ${RIPPLE[1]}.0));
    two = texture(uSurfaceRipple,
      vec2(-1.0, 1.0) * (rip - uSurfaceDrift.zw / vec2(${RIPPLE[0]}.0, ${RIPPLE[1]}.0)));
  }
  float open = w.wet * (1.0 - w.river) * near01(0.02, 0.5, w.shore) * (1.0 - 0.7 * w.calm);
  if (open <= 0.0) return;
  // over the shallows the water is clear glass, and the bottom is what one looks at
  float deep = open * near01(0.38, 0.92, w.depth);
  // where a gust lies the water is rough, elsewhere all but smooth
  float rough = mix(0.45, near01(0.40, 0.70, gust.g), min(1.0, uSurfaceShare.w * 1.6));
  // here the long swells tell, there the small waves of two crossing trains
  float kind = near01(0.35, 0.65, depthPatch);
  float slope = (swell.r - 0.5) * uSurfaceShare.z * (0.16 + 0.42 * kind)
    + (crest.a + swell.a - 1.0) * uSurfaceShare.y * (0.52 - 0.26 * kind) * (0.25 + 0.95 * rough);
  w.color *= 1.0 + deep * (slope * 0.80 + (0.5 - rough) * 0.16 * uSurfaceShare.w);
  w.color += deep * max(0.0, slope - 0.05) * vec3(0.10, 0.19, 0.21);
  float dash = crest.b * uSurfaceShare.y * open * near01(0.35, 0.75, rough) * (0.12 + 0.98 * near01(0.35, 0.85, w.depth))
    // they are white by daylight only
    * (1.0 - 0.94 * near01(0.0, 0.3, uNight));
  w.color = mix(w.color, vec3(0.80, 0.90, 0.91), clamp(dash * 1.15, 0.0, 0.85));
  float a = w.alpha;
  layTexel(w, one, uSurfaceShare.x * 0.9 * open);
  layTexel(w, two, uSurfaceShare.x * 0.65 * open);
  w.alpha = max(a, w.alpha);
}`,
};
