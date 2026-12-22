import { NIGHT_TINT } from '../fx';
import type { WaterFrame, WaterPart, WaterSite } from './parts';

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
  BEAMS = 3;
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
function gather(frame: WaterFrame, lamps: Float32Array, beams: Float32Array): number {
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
    n++;
  };
  let b = 0;
  beams.fill(0);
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

const SHARED = `
/* The chop of the surface as a height about 0: short level dashes that come and go. */
float skyChop(Water w) {
  vec2 run = vec2((uSkyDrift.x - uSkyDrift.y) * 32.0, (uSkyDrift.x + uSkyDrift.y) * 16.0);
  vec4 bend = noiseAt(w.at, 9.0);
  vec2 q = w.px - run + vec2(0.0, 15.0 * bend.r);
  vec2 q2 = w.px - run * 0.45 + vec2(uTime * 3.2, 12.0 * bend.g - uTime * 2.6);
  float a = noiseAt(vec2(q.x * 0.135, q.y + 0.05 * q.x) / 32.0, 5.3).a;
  float b = noiseAt(vec2(q2.x * 0.10, q2.y - 0.06 * q2.x) / 32.0, 4.1).a;
  return a + b - 1.0;
}
/* Where the point lies in the view, 0 to 1 right and down. */
vec2 skyPlace(Water w) { return (w.px - uSkyView.xy) / uSkyView.zw; }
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
    // world px of the foot, angle on the ground, brightness
    uSkyBeams: { value: new Float32Array(4 * BEAMS), type: 'vec4<f32>', size: BEAMS },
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
    u.uSkyLampCount =
      night > 0.02 ? gather(frame, u.uSkyLamps as Float32Array, u.uSkyBeams as Float32Array) : 0;
  },
  glsl: `${SHARED}
vec3 skyHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}
/* The rings of the drops, one at a time in each cell of \`size\` tiles: x light, y dark. */
vec2 skyRings(vec2 at, float size, float seed) {
  vec2 g = at / size, cell = floor(g);
  vec3 h = skyHash(cell + seed);
  float ph = uTime / (0.75 + 0.6 * h.x) + 9.0 * h.y, turn = floor(ph), t = ph - turn;
  // the next drop falls at another place
  vec3 k = fract(h.zxy * 7.31 + mod(turn, 512.0) * vec3(0.618, 0.755, 0.570));
  if (k.z > 0.70 * uRain) return vec2(0.0);
  vec2 d = g - cell - (0.33 + 0.34 * k.xy);
  float far = length(d), r = 0.04 + 0.28 * sqrt(t), thick = max(0.022, 0.8 / (32.0 * uZoom * size));
  float ring = near01(thick * 1.6, 0.0, abs(far - r)) + 0.6 * near01(thick * 1.4, 0.0, abs(far - r * 0.5));
  float side = dot(d, SUN) / max(far, 0.01);
  float fade = (1.0 - t) * (1.0 - t) * near01(0.32, 0.27, r);
  float drop = near01(0.055, 0.01, far) * near01(0.10, 0.0, t);
  return vec2(ring * fade * (0.62 + 0.38 * side) + 0.8 * drop, ring * fade * (0.5 - 0.5 * side));
}
void sky(inout Water w) {
  if (uSkyShare.w <= 0.0) return;
  float dusk = uSkyShare.x, night = uSkyShare.y, rain = uSkyShare.z;
  // rain darkens the sand beside the water
  if (w.wet < 1.0 && rain > 0.0)
    lay(w, vec3(0.33, 0.255, 0.17), 0.30 * rain * w.sand * near01(-1.45, -0.1, w.shore) * (1.0 - w.wet));
  if (w.wet <= 0.0) return;
  float open = w.wet * near01(0.0, 0.4, w.shore) * (1.0 - 0.6 * w.river);
  float deep = near01(0.15, 0.8, w.depth);
  float foam = near01(0.50, 0.82, min(w.color.r, min(w.color.g, w.color.b))) * near01(0.2, 0.6, w.alpha);
  float chop = skyChop(w);
  vec2 place = skyPlace(w);
  vec4 broad = noiseAt(w.at - uSkyDrift * 3.0, 17.0);
  if (dusk > 0.0) {
    // the long backs of the waves lie across the wind
    vec2 lie = downwind(w.at - uSkyDrift * 2.0) * vec2(1.0, 0.30);
    float back = noiseAt(lie, 5.5).r + 0.35 * chop - 0.5;
    vec3 slate = vec3(0.36, 0.325, 0.46) * (0.80 + 0.5 * dot(w.color, vec3(0.3, 0.5, 0.2)));
    w.color = mix(w.color, slate, dusk * 0.62 * deep * (1.0 - foam));
    w.color += dusk * deep * open * back * vec3(0.24, 0.12, 0.05);
    float toSun = near01(1.15, 0.0, place.x + 0.35 * place.y);
    float cut = mix(0.31, 0.15, toSun) - 0.45 * back - 0.12 * (broad.g - 0.5);
    float glint = near01(cut, cut + 0.15, chop) * (0.35 + 0.65 * near01(cut + 0.04, cut + 0.36, chop));
    w.glow += dusk * (1.0 - 0.8 * rain) * open * (0.35 + 0.65 * deep) * mix(vec3(0.95, 0.58, 0.42), vec3(1.0, 0.66, 0.30), toSun)
      * (1.45 * glint * (0.55 + 0.45 * toSun) + 0.085 * toSun);
  }
  if (night > 0.0) {
    vec3 dark = mix(vec3(0.72, 0.74, 0.62), vec3(0.80, 0.50, 0.44), deep);
    vec3 c = w.color * dark + vec3(0.012, 0.0, 0.0);
    c *= 1.0 + 0.55 * chop * open;
    // the painted streaks of a river stand in a darker water too
    w.color = mix(w.color, c, night * (1.0 - foam));
    lay(w, vec3(0.03, 0.09, 0.15), 0.62 * night * w.river * w.wet * (1.0 - foam));
    // foam keeps its white, and here and there a spark of sea light
    float spark = near01(0.16, 0.30, chop) * near01(0.5, 0.65, broad.r);
    w.glow += night * foam * (vec3(0.13, 0.12, 0.02) + spark * vec3(0.0, 0.26, 0.24));
  }
  if (rain > 0.0) {
    float grey = dot(w.color, vec3(0.30, 0.55, 0.15));
    vec3 dull = mix(vec3(grey), w.color, 0.30) * vec3(0.96, 1.04, 0.97) + vec3(0.05, 0.068, 0.062);
    // squalls: ruffled darker water that runs downwind
    float squall = near01(0.44, 0.66, broad.r);
    dull *= 1.0 - 0.20 * squall + 0.22 * chop;
    w.color = mix(w.color, dull, rain * (1.0 - foam) * w.wet);
    lay(w, vec3(0.25, 0.37, 0.39), 0.42 * rain * w.river * w.wet * (1.0 - foam));
    // white tops in the wind, more of them in the squalls
    float cut = 0.44 - 0.17 * near01(0.35, 0.9, uWind.z) - 0.10 * squall;
    float top = near01(cut, cut + 0.10, chop) * near01(0.35, 0.8, w.depth) * near01(0.3, 0.5, uWind.z);
    lay(w, vec3(0.86, 0.91, 0.91), 0.85 * top * (0.35 + 0.65 * noiseAt(w.at, 3.0).b) * rain * w.wet);
    if (w.texel < 0.07) {
      vec2 r = skyRings(w.at, 0.43, 3.0) + skyRings(w.at + vec2(0.31, 0.17), 0.31, 71.0);
      float near = near01(0.07, 0.03, w.texel) * w.wet;
      lay(w, vec3(0.09, 0.19, 0.22), 0.45 * clamp(r.y, 0.0, 1.0) * near);
      lay(w, vec3(0.84, 0.92, 0.93), 0.72 * clamp(r.x, 0.0, 1.0) * near);
    }
  }
}`,
  light: `${SHARED}
vec3 skyLight(in Water w) {
  if (w.wet <= 0.0) return vec3(0.0);
  float night = uSkyShare.y, fair = 1.0 - 0.85 * uSkyShare.z;
  float open = w.wet * near01(0.05, 1.1, w.shore) * (1.0 - 0.5 * w.river);
  float chop = skyChop(w);
  vec2 place = skyPlace(w);
  vec4 broad = noiseAt(w.at - uSkyDrift * 2.0, 15.0);
  // the moon's path: wider toward the viewer, torn at its sides
  float side = (place.x - 0.60 + 0.12 * place.y + 0.10 * (broad.g - 0.5)) / (0.13 + 0.12 * place.y);
  float path = exp(-side * side);
  float ruffled = broad.r - 0.5;
  float cut = 0.43 - 0.31 * path - 0.36 * ruffled;
  float glint = near01(cut, cut + 0.15, chop) * (0.42 + 0.58 * near01(cut + 0.05, cut + 0.42, chop));
  // seen from far off the glints run together
  float fine = near01(0.075, 0.03, w.texel);
  glint = mix(0.30 * path * (0.8 + ruffled), glint, fine);
  float moon = near01(0.35, 0.95, night) * fair * open;
  vec3 sum = moon * (vec3(0.52, 0.64, 0.80) * glint * (0.45 + 0.55 * path) + vec3(0.022, 0.040, 0.062) * path);
  float lit = near01(0.08, 0.85, night) * w.wet;
  for (int i = 0; i < uSkyLampCount; i++) {
    vec4 l = uSkyLamps[i];
    vec2 d = w.px - l.xy;
    float reach = 1.1 * l.z + 26.0;
    if (abs(d.x) > 30.0 || d.y < -14.0 || d.y > l.z + 2.4 * reach) continue;
    float t = max(0.0, d.y - l.z) / reach;
    float wide = 2.6 + 0.055 * max(0.0, d.y);
    float x = abs(d.x + 7.0 * chop * near01(0.0, 40.0, d.y)) / wide;
    float line = near01(-5.0, 5.0, d.y) * exp(-1.5 * t * t - 0.5 * t) * near01(2.4, 1.6, t);
    float dash = near01(-0.06, 0.12, chop + 0.24 * (1.0 - x) - 0.10 * t);
    float col = line * dash * near01(2.1, 0.3, x);
    float pool = exp(-(d.x * d.x + 4.0 * d.y * d.y) / 190.0);
    sum += lit * l.w * (vec3(1.0, 0.58, 0.18) * (0.84 * col + 0.16 * pool)
      + vec3(0.30, 0.26, 0.16) * col * near01(1.0, 0.0, x) * line);
  }
  for (int i = 0; i < ${BEAMS}; i++) {
    vec4 b = uSkyBeams[i];
    if (b.w <= 0.0) continue;
    vec2 d = (w.px - b.xy) * vec2(1.0, 2.0) / 45.0, way = vec2(cos(b.z), sin(b.z));
    float along = abs(dot(d, way)), off = abs(d.x * way.y - d.y * way.x);
    if (along > 10.0 || off > 0.3 + 0.2 * along) continue;
    float ray = near01(0.06 + 0.20 * along, 0.02 * along, off) * near01(10.0, 1.0, along) * near01(0.1, 0.8, along);
    sum += lit * b.w * ray * vec3(1.0, 0.86, 0.58) * (0.13 + 0.60 * near01(0.0, 0.22, chop));
  }
  return sum;
}`,
};
