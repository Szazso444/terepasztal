import { BufferImageSource } from 'pixi.js';
import { NIGHT_TINT } from '../fx';
import type { WaterFrame, WaterPart, WaterSite } from './parts';
import {
  GLINTS_RES,
  GLINTS_SIZE,
  RINGS_RES,
  RINGS_SIZE,
  STROKES_RES,
  STROKES_SIZE,
  STROKE_LONG,
  glintPixels,
  ringPixels,
  strokePixels,
} from './skyPaint';

/**
 * What the sky and the lamps do to the water. By day in fair weather it does nothing.
 *
 * Dusk: slate and violet in the troughs, a warm sheen on the backs of the waves and warm glints
 * toward the low sun, on the left. Night: the open water goes blue-black, the shallows stay a shade
 * lighter, foam stays pale. Over the night, in the second pass: the moon's path of broken glints,
 * which keeps its place in the view as a real one does while the glints lie on the water; every
 * lamp and lit window drawn out downward; the lighthouse's beam on the wave tops. Rain: a duller,
 * greyer sea, rings that open and fade, squalls that run downwind, darker sand.
 */
/** Lights drawn out on the water at once, and lighthouses. */
const LAMPS = 24,
  BEAMS = 3,
  /** Upright strips the view is cut into, each with the lights that reach into it. */
  STRIPS = 24;
/** World pixels to either side of a light that it can reach. */
const LAMP_WIDE = 26;
/** World pixels a light's column goes on below its mirror image, for its height over the water. */
const REACH_OF = (up: number) => 1.1 * up + 26;
/** Tiles a second the water's glints go downwind, in a calm and what a storm adds. */
const DRIFT = 0.05,
  DRIFT_WIND = 0.22;

/**
 * How much of dusk or dawn is in the night overlay's colour, 0 to 1: the overlay mixes day, night
 * and dusk and dims it all in rain (`DayNight`, fx.ts), and only the dusk takes blue away.
 */
export function duskOf(tint: readonly [number, number, number], night: number): number {
  const dim = tint[0] / (1 - (1 - NIGHT_TINT[0]) * night),
    blue = 1 - (1 - NIGHT_TINT[2]) * night - tint[2] / Math.max(0.05, dim);
  return Math.max(0, Math.min(1, blue / 0.4));
}

const drift = { x: 0, y: 0, clock: -1 };
let level: WaterSite['elevation'] = () => 0;

/** Puts what shines on the water in view into the uniforms. */
function gather(
  frame: WaterFrame,
  lamps: Float32Array,
  beams: Float32Array,
  strips: Int32Array,
): number {
  const { view, afloat, afloatCount, lanterns, shoreLights } = frame;
  let n = 0;
  const add = (x: number, y: number, up: number, bright: number) => {
    if (n >= LAMPS || bright <= 0) return;
    if (x < view.x - 40 || x > view.x + view.w + 40) return;
    if (y > view.y + view.h || y + up + 2.4 * REACH_OF(up) < view.y) return;
    lamps[n * 4] = x;
    lamps[n * 4 + 1] = y;
    lamps[n * 4 + 2] = up;
    lamps[n * 4 + 3] = bright;
    const strip = (at: number) =>
      Math.max(0, Math.min(STRIPS - 1, Math.floor(((at - view.x) / view.w) * STRIPS)));
    for (let k = strip(x - LAMP_WIDE); k <= strip(x + LAMP_WIDE); k++) strips[k] |= 1 << n;
    n++;
  };
  let b = 0;
  beams.fill(0);
  strips.fill(0);
  for (let k = 0; k < afloatCount; k++) {
    const f = afloat[k];
    if (!f.lamp) continue;
    const px = (f.x - f.y) * 32,
      py = (f.x + f.y) * 16 + level(f.x, f.y);
    add(px, py, f.lamp, f.alpha);
    // what is no boat and has a lamp is a lighthouse
    if (f.half || b >= BEAMS) continue;
    beams[b * 4] = px;
    beams[b * 4 + 1] = py;
    beams[b * 4 + 2] = f.angle;
    beams[b * 4 + 3] = f.alpha;
    b++;
  }
  for (let k = 0; k < lanterns.length; k++) {
    const l = lanterns[k];
    add((l.x - l.y) * 32, (l.x + l.y) * 16 + level(l.x, l.y), l.up, 1);
  }
  for (let k = 0; k < shoreLights.length; k++) {
    const l = shoreLights[k];
    add(l.x, l.y, l.up, l.bright);
  }
  return n;
}

const sheet = (pixels: Uint8Array, size: number) =>
  new BufferImageSource({
    resource: pixels,
    width: size,
    height: size,
    format: 'rgba8unorm',
    // the channels are numbers, not a colour with its alpha
    alphaMode: 'no-premultiply-alpha',
    scaleMode: 'linear',
    mipmapFilter: 'nearest',
    addressMode: 'repeat',
    autoGenerateMipmaps: true,
    autoGarbageCollect: false,
  });

const SHARED = `
const vec2 SKY_ACROSS = vec2(0.105, 0.115), SKY_LOW = vec2(0.17, 0.10);
/* The lamps that can reach this point: a bit for each. */
int skyLamps() {
  if (uSkyLampCount == 0) return 0;
  return uSkyStrips[clamp(int((vPx.x - uSkyView.x) / uSkyView.z * ${STRIPS}.0), 0, ${STRIPS - 1})];
}
/* Where the point lies in the view, 0 to 1 right and down. */
vec2 skyPlace() { return (vPx - uSkyView.xy) / uSkyView.zw; }
/* The path of the moon, at \`at\` in the view and leaning a little, wider toward the viewer. */
float skySide(vec2 place, float at, vec2 wide) {
  return (place.x - at + 0.10 * place.y) / (wide.x + wide.y * place.y);
}
/* The wind's way so far, in world pixels. */
vec2 skyRun() { return vec2((uSkyDrift.x - uSkyDrift.y) * 32.0, (uSkyDrift.x + uSkyDrift.y) * 16.0); }
/* How the swell bends all that lies level on it: glints and mirrored lamps alike. */
float skyBend(vec2 px) {
  return 5.0 * sin(px.x * 0.021 + px.y * 0.013) + 2.0 * sin(px.x * 0.057 - px.y * 0.031)
    + 0.9 * sin(px.x * 0.13 + px.y * 0.07 + uTime * 0.9);
}
/* The sheet of glints (skyPaint.ts), which lies on the water and runs with the wind. */
vec4 skySheet(vec2 px) {
  px.y += skyBend(px);
  return textureLod(uSkyGlints, (px - skyRun()) / ${(GLINTS_SIZE / GLINTS_RES).toFixed(1)}, max(0.0, ${(Math.log2(GLINTS_RES) - 0.35).toFixed(3)} - log2(uZoom)));
}
/* How bright a glint is where \`light\` of the sky falls: each comes at its turn, and trembles. */
float skyShow(vec4 g, float light) {
  light *= 0.84 + 0.26 * sin(uTime * (1.3 + 1.9 * g.b) + g.b * 43.0);
  return g.r * near01(g.g - 0.03, g.g + 0.12, light);
}
/*
 * The lamps mirrored in the ripples here: xyz their colour, w how much of the point they take. Each
 * is a stack of strokes, close and narrow at the lamp, then fewer, longer and further to the sides.
 */
vec4 skyMirrored() {
  vec4 sum = vec4(0.0);
  int lamps = skyLamps();
  if (lamps == 0) return sum;
  float y = vPx.y + 0.8 * skyBend(vPx) - skyRun().y;
  for (int i = 0; i < uSkyLampCount; i++) {
    if ((lamps >> i & 1) == 0) continue;
    vec4 l = uSkyLamps[i];
    vec2 d = vPx - l.xy;
    float reach = l.z + 2.1 * (1.1 * l.z + 26.0);
    if (abs(d.x) > ${LAMP_WIDE}.0 || d.y < -2.0 || d.y > reach) continue;
    float t = clamp(d.y / reach, 0.0, 1.0), wide = 0.50 + 1.05 * t;
    vec4 k = textureLod(uSkyStrokes, vec2(d.x / wide + 37.0 * float(i), y) / ${(STROKES_SIZE / STROKES_RES).toFixed(1)}, max(0.0, ${(Math.log2(STROKES_RES) - 0.6).toFixed(3)} - log2(uZoom)));
    // where the middle of this stroke lies beside the lamp, which sways a little further down
    float x = d.x - (k.a - 0.5) * ${(2 * STROKE_LONG).toFixed(1)} * wide + 2.2 * t * sin(y * 0.11 + uTime * 0.8);
    float spread = 2.7 + 8.5 * t;
    float light = (1.60 - 1.38 * pow(t, 0.66)) * exp(-x * x / (spread * spread)) * near01(1.0, 0.8, t) * near01(-2.0, 0.0, d.y);
    light *= 0.88 + 0.20 * sin(uTime * (1.6 + 2.2 * k.b) + k.b * 43.0);
    float a = k.r * near01(k.g - 0.02, k.g + 0.07, light) * l.w * (1.0 - 0.45 * t);
    sum.rgb += mix(vec3(1.0, 0.50, 0.13), vec3(1.0, 0.88, 0.56), near01(0.40, 0.80, a)) * a;
    sum.w = max(sum.w, a);
  }
  sum.rgb = min(sum.rgb, vec3(1.0, 0.90, 0.60));
  return sum;
}
/* Ruffled lanes and calm ones between them, level on the screen: about 0.5. */
float skyLanes() {
  // bent and leaning, so that from far off no lane is seen twice
  vec2 q = vPx * mat2(0.0075, 0.0052, -0.0036, 0.029)
    + 0.55 * sin(vec2(vPx.y * 0.0163 + vPx.x * 0.0021, vPx.x * 0.0087 + vPx.y * 0.0031));
  return noiseAt(q - uSkyDrift * vec2(0.5, 0.2), 7.0).r;
}
`;

export const sky: WaterPart = {
  name: 'sky',
  uniforms: () => ({
    // how much of it there is to do: dusk, night, rain, and any of them
    uSkyShare: { value: new Float32Array(4), type: 'vec4<f32>' },
    uSkyDrift: { value: new Float32Array(2), type: 'vec2<f32>' },
    uSkyView: { value: new Float32Array([0, 0, 1, 1]), type: 'vec4<f32>' },
    // world px of the foot, height over the water, brightness
    uSkyLamps: { value: new Float32Array(4 * LAMPS), type: 'vec4<f32>', size: LAMPS },
    uSkyLampCount: { value: 0, type: 'i32' },
    uSkyBeamCount: { value: 0, type: 'i32' },
    // the lamps of each strip of the view, a bit for each
    uSkyStrips: { value: new Int32Array(STRIPS), type: 'i32', size: STRIPS },
    // world px of the foot, angle on the ground, brightness
    uSkyBeams: { value: new Float32Array(4 * BEAMS), type: 'vec4<f32>', size: BEAMS },
  }),
  textures: () => ({
    uSkyGlints: sheet(glintPixels(), GLINTS_SIZE),
    uSkyRings: sheet(ringPixels(), RINGS_SIZE),
    uSkyStrokes: sheet(strokePixels(), STROKES_SIZE),
  }),
  site(site) {
    level = site.elevation;
  },
  update(frame, u) {
    const { wind, view, night, rain } = frame;
    // both passes ask, the water moves once
    if (frame.clock !== drift.clock) {
      drift.clock = frame.clock;
      const go = frame.dt * (DRIFT + DRIFT_WIND * wind.strength);
      drift.x = (drift.x + go * wind.tile.x) % 4096;
      drift.y = (drift.y + go * wind.tile.y) % 4096;
    }
    const share = u.uSkyShare as Float32Array,
      dusk = duskOf(frame.tint, night);
    share[0] = dusk;
    share[1] = night;
    share[2] = rain;
    share[3] = Math.max(dusk, night, rain) > 0.01 ? 1 : 0;
    const at = u.uSkyDrift as Float32Array,
      see = u.uSkyView as Float32Array;
    at[0] = drift.x;
    at[1] = drift.y;
    see[0] = view.x;
    see[1] = view.y;
    see[2] = view.w;
    see[3] = view.h;
    const beams = u.uSkyBeams as Float32Array;
    u.uSkyLampCount =
      night > 0.02
        ? gather(frame, u.uSkyLamps as Float32Array, beams, u.uSkyStrips as Int32Array)
        : 0;
    let turning = 0;
    if (night > 0.02) while (turning < BEAMS && beams[turning * 4 + 3] > 0) turning++;
    u.uSkyBeamCount = turning;
  },
  glsl: `${SHARED}
/* The rings of the drops: x their light, y their dark side. */
vec2 skyRings(float many) {
  vec4 d = textureLod(uSkyRings, vPx / ${(RINGS_SIZE / RINGS_RES).toFixed(1)}, max(0.0, ${(Math.log2(RINGS_RES) - 0.3).toFixed(3)} - log2(uZoom)));
  if (d.r > 0.99) return vec2(0.0);
  float ph = uTime * (0.7 + 0.7 * fract(d.g * 7.0)) + d.g * 31.0, turn = floor(ph), t = ph - turn;
  float luck = fract(d.g * 57.0 + turn * 0.618);
  if (luck > many) return vec2(0.0);
  float left = 1.0 - t, strong = (0.35 + 0.65 * fract(luck * 23.0)) * left * left;
  if (d.b < 0.34) return vec2(near01(1.0, 0.1, d.r) * near01(0.30, 0.0, t) * 0.9, 0.0);
  float thick = 0.12 / d.b;
  float ring = near01(thick, 0.0, abs(d.r - 0.9 * sqrt(t)));
  return vec2(ring * (0.25 + 0.75 * d.a), ring * (1.0 - d.a) * 0.8) * strong;
}
void sky(inout Water w) {
  if (uSkyShare.w <= 0.0) return;
  float dusk = uSkyShare.x, night = uSkyShare.y, rain = uSkyShare.z;
  // rain darkens the sand beside the water
  if (w.wet < 1.0 && rain > 0.0)
    lay(w, vec3(0.33, 0.255, 0.17), 0.30 * rain * w.sand * near01(-1.45, -0.1, w.shore) * (1.0 - w.wet));
  // the night's colour is the brightest foam can get, and it is violet: with less blue it is pale
  float foam = near01(0.44, 0.80, min(w.color.r, min(w.color.g, w.color.b))) * near01(0.1, 0.6, w.alpha);
  if (foam * night > 0.0) {
    // here and there a spark of sea light in it
    vec3 pale = mix(vec3(1.0, 1.06, 0.80), vec3(0.45, 1.08, 0.90), 0.75 * near01(0.68, 0.78, surfaceCrest.a) * near01(1.2, 0.5, w.far));
    w.color = mix(w.color, min(w.color * 1.06, 1.0) * pale, foam * night);
  }
  if (w.wet <= 0.0) return;
  // a river is the same water in the same light: its painting shows through less than by day
  if (w.river > 0.0)
    lay(w, mix(vec3(0.17, 0.48, 0.45), vec3(0.06, 0.47, 0.45), night), w.wet * sqrt(w.river) * near01(0.0, 0.16, w.shore)
      * 0.94 * near01(0.0, 0.5, max(max(dusk, night), rain)));
  float open = near01(0.03, mix(0.45, 0.22, w.river), w.shore);
  float deep = mix(near01(0.15, 0.8, w.depth), 0.30, w.river);
  // out at sea what is white is a crest: it takes the light of the hour
  foam *= 1.0 - 0.75 * near01(0.55, 0.95, w.depth);
  if (dusk + night > 0.01) {
    vec2 place = skyPlace();
    if (dusk > 0.01) {
      float lanes = skyLanes(), ruffled = near01(0.34, 0.64, lanes);
      vec4 g = skySheet(vPx);
      float fine = near01(0.09, 0.05, w.texel);
      float on = near01(0.0, 0.55, dusk), toSun = near01(1.05, 0.05, place.x + 0.22 * place.y);
      float side = skySide(place, 0.27, SKY_LOW), path = exp(-side * side);
      // the glaze of the low sky: rose and apricot toward the sun, violet away from it
      vec3 slate = vec3(0.32, 0.33, 0.50) * (0.72 + 0.7 * dot(w.color, vec3(0.3, 0.5, 0.2)));
      vec3 glaze = mix(vec3(0.42, 0.29, 0.52), vec3(1.0, 0.60, 0.40), toSun * 0.75 + 0.25 * path);
      // the shallows give up some of their green to the sky, but for a rim at the sand
      vec3 c = mix(w.color, dot(w.color, vec3(0.3, 0.5, 0.2)) * vec3(0.92, 0.90, 1.02), 0.24 * max(w.river, near01(0.05, 0.7, w.shore)));
      c = mix(c, slate, 0.66 * deep);
      c = mix(c, glaze, open * (0.10 + 0.90 * deep) * (0.12 + 0.20 * toSun + 0.24 * path) * (0.45 + 1.1 * lanes)
        * (0.75 + 0.5 * surfaceSwell.r));
      float light = fine * clamp((0.26 + 0.36 * toSun + 0.60 * path) * (0.28 + 0.90 * ruffled), 0.0, 1.0);
      float i = skyShow(g, light) * open * (0.60 + 0.40 * deep);
      vec3 rim = mix(vec3(0.66, 0.36, 0.58), vec3(1.0, 0.50, 0.24), toSun);
      vec3 core = mix(vec3(0.92, 0.58, 0.66), vec3(1.0, 0.84, 0.50), toSun);
      c = mix(c, mix(rim, core, near01(0.35, 0.85, i)), min(1.0, 2.6 * i) * mix(0.70, 1.0, toSun) * (1.0 - 0.8 * rain));
      w.color = mix(w.color, c, on * (1.0 - foam));
      w.glow += on * (1.0 - rain) * i * mix(0.45, 1.3, toSun) * vec3(0.42, 0.24, 0.08);
    }
    if (night > 0.0) {
      // a dark sky lies on all of it: little is left of the shallows' green, but for a rim at the sand
      float rim = near01(0.9, 0.08, w.shore);
      vec3 c = w.color * mix(vec3(0.62, 0.60, 0.58), vec3(0.80, 0.52, 0.46), deep);
      c = mix(c, dot(c, vec3(0.3, 0.5, 0.2)) * vec3(0.52, 0.86, 1.12), mix(0.50, 0.18, rim) * (1.0 - 0.6 * deep));
      c *= (1.0 + 0.35 * rim) * (0.80 + 0.40 * surfaceCrest.a);
      // the sky's own light on the backs of the swells, most under the moon
      float side = skySide(place, 0.58, SKY_ACROSS), path = exp(-0.40 * side * side);
      c += open * (1.0 - 0.7 * rain) * near01(0.2, 0.8, surfaceSwell.r) * (0.04 + 0.30 * path) * vec3(0.22, 0.31, 0.37);
      w.color = mix(w.color, c, night * (1.0 - foam));
    }
    // while the night is young the lamps are mirrored here; later they outshine what this can show
    if (uSkyLampCount > 0 && night < 0.7) {
      vec4 m = skyMirrored();
      lay(w, m.rgb / max(m.w, 0.01), m.w * near01(0.06, 0.34, night) * near01(0.7, 0.5, night) * 0.85 * w.wet);
    }
  }
  if (rain > 0.0) {
    vec4 broad = noiseAt(w.at - uSkyDrift * 3.0, 17.0);
    float grey = dot(w.color, vec3(0.30, 0.55, 0.15));
    vec3 dull = mix(vec3(grey), w.color, 0.30) * vec3(0.96, 1.04, 0.97) + vec3(0.05, 0.068, 0.062);
    // no spark under a closed sky: what was bright is only paler
    dull = mix(dull, min(dull, vec3(0.42, 0.50, 0.49)), 0.8);
    // squalls: ruffled darker water that runs downwind, its waves broad and grey on their backs
    float squall = near01(0.42, 0.66, broad.r);
    dull *= 1.0 - 0.22 * squall;
    dull += near01(0.52, 0.80, surfaceSwell.r * 0.6 + surfaceCrest.a * 0.4) * near01(0.2, 0.7, uWind.z)
      * deep * (0.35 + 0.65 * squall) * vec3(0.12, 0.135, 0.13);
    w.color = mix(w.color, dull, rain * (1.0 - foam) * w.wet);
    float near = near01(0.075, 0.035, w.texel) * near01(0.06, 0.28, w.shore);
    if (near > 0.0) {
      vec2 r = skyRings(uRain * (0.28 + 0.66 * near01(0.30, 0.68, broad.g))) * near * mix(1.0, 0.6, night);
      // on the pale shallows it is the dark side that shows
      lay(w, vec3(0.07, 0.16, 0.18), mix(0.95, 0.60, deep) * r.y);
      lay(w, mix(vec3(0.90, 0.96, 0.95), vec3(0.72, 0.81, 0.81), deep), 0.90 * r.x);
    }
  }
}`,
  lit: `${SHARED}
bool skyLit() {
  if (uSkyShare.y > 0.35 && abs(skySide(skyPlace(), 0.58, SKY_ACROSS)) < 1.65) return true;
  int lamps = skyLamps();
  if (lamps != 0) for (int i = 0; i < uSkyLampCount; i++) {
    if ((lamps >> i & 1) == 0) continue;
    vec4 l = uSkyLamps[i];
    vec2 d = vPx - l.xy;
    if (abs(d.x) < ${LAMP_WIDE}.0 && d.y > -2.0 && d.y < 3.4 * l.z + 55.0) return true;
  }
  for (int i = 0; i < uSkyBeamCount; i++) {
    vec4 b = uSkyBeams[i];
    vec2 d = (vPx - b.xy) * vec2(1.0, 2.0) / 45.0, way = vec2(cos(b.z), sin(b.z));
    float along = abs(dot(d, way));
    if (along < 10.0 && abs(d.x * way.y - d.y * way.x) < 0.06 + 0.2 * along) return true;
  }
  return false;
}`,
  light: `
vec3 skyLight(in Water w) {
  if (w.wet <= 0.0) return vec3(0.0);
  float night = uSkyShare.y, fair = 1.0 - 0.9 * uSkyShare.z;
  float lit = near01(0.5, 0.7, night) * w.wet;
  vec4 g = skySheet(vPx), m = skyMirrored();
  vec3 sum = lit * m.rgb * 0.95;
  float side = skySide(skyPlace(), 0.58, SKY_ACROSS), moon = near01(0.45, 0.95, night) * fair;
  if (moon > 0.0 && abs(side) < 1.65) {
    float path = exp(-side * side) * near01(1.65, 1.1, abs(side)), lanes = skyLanes();
    float light = min(1.0, path * (0.20 + 1.15 * near01(0.34, 0.62, lanes)));
    float i = mix(0.16 * light, skyShow(g, light), near01(0.09, 0.05, w.texel));
    float open = near01(0.04, mix(0.9, 0.24, w.river), w.shore) * w.wet;
    // silver on all the ripples, brighter dashes on some, white on the few that are brightest
    vec3 shine = vec3(0.075, 0.125, 0.170) * light * (0.35 + 1.5 * near01(0.40, 0.92, g.a));
    shine += mix(vec3(0.30, 0.46, 0.62), vec3(0.86, 0.93, 1.0), near01(0.55, 0.95, i)) * i;
    sum += moon * open * (1.0 - m.w) * shine;
  }
  for (int i = 0; i < uSkyBeamCount; i++) {
    vec4 b = uSkyBeams[i];
    vec2 d = (vPx - b.xy) * vec2(1.0, 2.0) / 45.0, way = vec2(cos(b.z), sin(b.z));
    float along = abs(dot(d, way)), off = abs(d.x * way.y - d.y * way.x);
    if (along > 10.0 || off > 0.06 + 0.2 * along) continue;
    float ray = near01(0.06 + 0.20 * along, 0.02 * along, off) * near01(10.0, 1.0, along) * near01(0.1, 0.8, along);
    sum += lit * b.w * ray * vec3(1.0, 0.84, 0.54) * (0.10 + 0.10 * near01(0.4, 0.8, g.a) + 0.85 * skyShow(g, 0.95));
  }
  return sum;
}`,
};
