import { BufferImageSource, type TextureSource } from 'pixi.js';
import { DIR_DX, DIR_DY, type Dir } from '../../engine/iso';
import { ICE_STEPS, NEVER, iceOf } from '../../sim/ice';
import { Terrain, type GameMap } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';
import { RINKS } from '../iceLife';
import type { WaterPart } from './parts';

/**
 * The ice of winter, over all the water has to show. Each point has the frost it closes at
 * (src/sim/ice.ts); as the frost passes it the water first goes dark and still, then carries plates
 * that grow together, and at last lies closed: clear and dark while it is thin, pale when it is
 * thick, with cracks across it and snow in drifts. In a thaw the snow goes first, pools of melt
 * stand on the ice, and it breaks up into plates again. A river that does not close carries its
 * plates downstream.
 */
/** Seconds a drifting plate is followed before the next takes its place, and tiles it goes in one. */
const DRIFT_FOR = 7,
  DRIFT = 0.2;

/** r the frost a point closes at, g and b the way a river runs (0.5 none), a the way a tug keeps
 * open (`writeLane`). */
export function icePixels(map: LandscapeMap): Uint8Array {
  const { w, h, terrain, flowDir } = map,
    needs = iceOf(map as GameMap),
    out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        o = i * 4,
        dir = flowDir?.[i] ?? 0;
      let need = needs[i];
      if (terrain[i] !== Terrain.Water) {
        // the shore lies between two tiles: the land takes the number of the water beside it
        let sum = 0,
          n = 0;
        for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++)
          for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++)
            if (terrain[v * w + u] === Terrain.Water) {
              sum += needs[v * w + u];
              n++;
            }
        need = n ? Math.round(sum / n) : NEVER;
      }
      out[o] = need;
      out[o + 1] = dir ? 128 + 127 * DIR_DX[(dir - 1) as Dir] : 128;
      out[o + 2] = dir ? 128 + 127 * DIR_DY[(dir - 1) as Dir] : 128;
    }
  return out;
}

/** Puts the tugs' ways (lane.ts) into the picture's a, or takes them out. */
export function writeLane(pixels: Uint8Array, lane: Uint8Array | null) {
  for (let i = 0; i * 4 < pixels.length; i++) pixels[i * 4 + 3] = lane?.[i] ?? 0;
}
/** The way each picture has in it. */
const written = new WeakMap<TextureSource, Uint8Array | null>();

const picture = (resource: Uint8Array, width: number, height: number) =>
  new BufferImageSource({
    resource,
    width,
    height,
    format: 'rgba8unorm',
    alphaMode: 'no-premultiply-alpha',
    scaleMode: 'linear',
    addressMode: 'clamp-to-edge',
    autoGarbageCollect: false,
  });

const f = (n: number) => n.toFixed(5);
/** How open a tug keeps the water here: along its way, ragged at the sides. */
const LANE = `
float iceLane(in Water w, vec4 lie) {
  if (lie.a <= 0.0) return 0.0;
  return near01(0.36, 0.52, lie.a + (noiseAt(w.at, 5.0).g - 0.5) * 0.30);
}`;
/** How far the frost is past what the point needs: what both passes read. */
const PAST = `
float icePast(in Water w, out vec4 lie) {
  lie = textureLod(uIceNeed, (w.p + 0.5) / uMap, 0.0);
  float need = lie.r * ${f(255 / ICE_STEPS)};
  // a river is held open longest down its middle, where the current is
  need += w.river * (0.30 * near01(0.02, 0.42, w.far) - 0.10);
  need += max(0.0, w.past) * 0.4;
  float past = uIce.x - need;
  if (past < -0.45) return past;
  return past + (noiseAt(w.at, 34.0).g - 0.5) * 0.20 + (noiseAt(w.at, 7.0).r - 0.5) * 0.11;
}`;

export const ice: WaterPart = {
  name: 'ice',
  uniforms: () => ({
    // the frost, how far a thaw has come, the snow on it
    uIce: { value: new Float32Array(3), type: 'vec3<f32>' },
    // where people skate (iceLife.ts): the middle, how far out, and how well it is swept
    uIceRinks: { value: new Float32Array(4 * RINKS), type: 'vec4<f32>', size: RINKS },
  }),
  textures: (): Record<string, TextureSource> => ({
    uIceNeed: picture(new Uint8Array([NEVER, 128, 128, 0]), 1, 1),
  }),
  site({ map }, _uniforms, pictures) {
    const s = pictures.uIceNeed as BufferImageSource;
    s.resource = icePixels(map);
    s.resize(map.w, map.h);
    s.update();
    written.delete(s);
  },
  update(frame, u, pictures) {
    const s = pictures?.uIceNeed as BufferImageSource | undefined,
      lane = frame.ice.lane ?? null;
    if (s && (written.get(s) ?? null) !== lane) {
      writeLane(s.resource as Uint8Array, lane);
      s.update();
      written.set(s, lane);
    }
    const v = u.uIce as Float32Array;
    v[0] = frame.ice.frost;
    v[1] = frame.ice.thaw;
    v[2] = frame.ice.snow;
    (u.uIceRinks as Float32Array).set(frame.ice.rinks);
  },
  mutes: `${PAST}${LANE}
float iceMutes(in Water w) {
  if (uIce.x <= 0.0) return 0.0;
  vec4 lie;
  float past = icePast(w, lie);
  return near01(0.0, 0.10, past) * (1.0 - iceLane(w, lie));
}`,
  glsl: `${PAST}${LANE}
// plates of ice: r the distance to the gap round the plate, g its own number, b how it faces the light
vec3 icePlates(vec2 p, float tight) {
  vec2 c = floor(p), to = vec2(0.0);
  float a = 9.0, b = 9.0, own = 0.0;
  for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++) {
      vec2 k = c + vec2(i, j);
      vec2 r = fract(sin(vec2(dot(k, vec2(127.1, 311.7)), dot(k, vec2(269.5, 183.3)))) * 43758.5453);
      vec2 o = k + 0.12 + 0.76 * r - p;
      float d = length(o);
      if (d < a) { b = a; a = d; own = fract(r.x * 7.3 + r.y * 3.1); to = o; }
      else if (d < b) b = d;
    }
  // loose plates have worn each other round, where they lie close they fit
  return vec3(mix(min(b - a, 1.25 * (0.66 - a)), b - a, tight), own, dot(-to / max(a, 0.001), SUN));
}
// a sheet of plates over what is there; keep: share of the plates that are there, gap: how far apart
void iceSheet(inout Water w, vec2 p, float size, float keep, float gap, vec3 top, float a) {
  if (keep <= 0.0 || a <= 0.0) return;
  vec2 bent = p + (noiseAt(p, 3.1).rg - 0.5) * 0.5;
  vec3 plate = icePlates(bent / size, near01(0.12, 0.03, gap));
  // two pixels of the screen wide: a tile is half as high as wide there
  float soft = min(0.30, 0.03 + 3.0 * w.texel / size);
  // a plate starts as a small one in the middle of its place and grows as its share is passed: where
  // the share ends it has no size left, so none is cut off by the line
  float own = gap + 0.90 * near01(keep - 0.45, keep, plate.g);
  float on = near01(own - soft, own + soft, plate.r) * step(plate.g, keep) * a;
  // the water in its lee is dark
  float lee = near01(own - 0.24, own, plate.r) * near01(0.3, -0.7, plate.b) * step(plate.g, keep);
  w.color = mix(w.color, w.color * vec3(0.55, 0.66, 0.74), lee * a * 0.8);
  float rim = near01(own + 0.20, own + 0.04, plate.r);
  vec3 c = top * (0.93 + 0.14 * plate.g);
  c = mix(c, vec3(0.97, 0.99, 1.0), rim * near01(-0.1, 0.8, plate.b) * 0.75);
  c = mix(c, vec3(0.50, 0.68, 0.76), rim * near01(0.2, -0.8, plate.b) * 0.55);
  lay(w, c, on);
}
// the drifts' own way: drawn out along the wind that laid them
vec2 iceTurned(vec2 v) { return vec2(v.x * 0.80 + v.y * 0.60, (v.y * 0.80 - v.x * 0.60) * 2.6); }
float iceDrift(vec2 q) { return 0.62 * noiseAt(q, 21.0).r + 0.38 * noiseAt(q + 3.0, 8.0).g; }
// melt that stands on the ice, clear and blue, deeper in its middle
float icePooled(vec4 worn, float thaw) { return near01(0.60, 0.625, worn.g + 0.08 * (worn.a - 0.5)) * near01(0.3, 0.9, thaw); }
vec3 icePool(in Water w, vec4 worn) {
  vec3 c = mix(vec3(0.52, 0.76, 0.79), vec3(0.25, 0.55, 0.63), near01(0.60, 0.74, worn.g));
  return c + near01(0.70, 0.95, surfaceSwell.r) * 0.08;
}
void ice(inout Water w) {
  float frost = uIce.x, thaw = uIce.y;
  if (frost <= 0.0 || w.wet <= 0.0) return;
  vec4 lie;
  float past = icePast(w, lie);
  if (past < -0.45) return;
  // in a thaw it comes apart into plates again before it goes, the thickest last
  float shut = near01(0.05, 0.17, past) * (1.0 - thaw * near01(0.62, 0.34, past));
  // a tug's way is open water with what it broke adrift in it
  float lane = iceLane(w, lie);
  shut *= 1.0 - lane;
  vec3 pale = mix(vec3(0.74, 0.86, 0.90), vec3(0.90, 0.95, 0.98), uIce.z);
  if (shut < 1.0) {
    // before it freezes the water is dark, heavy and dull
    float chill = near01(-0.30, 0.05, past) * w.wet;
    w.color = mix(w.color, mix(vec3(dot(w.color, vec3(0.3, 0.5, 0.2))), w.color, 0.55) * vec3(0.72, 0.84, 0.92), chill * 0.7);
    vec2 flow = lie.gb * 2.0 - 1.004;
    float runs = min(1.0, length(flow)) * near01(0.2, 0.7, w.river);
    float keep = near01(-0.14, 0.12, past) * 0.92 + thaw * 0.12 * near01(-0.2, 0.05, past);
    float gap = mix(0.20, 0.02, near01(0.0, 0.16 + 0.34 * thaw, past));
    keep = mix(keep, min(keep, 0.34), lane);
    gap = mix(gap, 0.22, lane);
    if (runs > 0.05) {
      // plates adrift: two sheets that go with the river, each fading in as the other goes
      float drift = near01(-0.42, -0.02, past) * (0.76 + 0.16 * thaw);
      vec2 way = flow / max(length(flow), 0.01);
      for (int k = 0; k < 2; k++) {
        float t = fract(uTime / ${f(DRIFT_FOR)} + 0.5 * float(k)), turn = floor(uTime / ${f(DRIFT_FOR)} + 0.5 * float(k));
        float shows = near01(0.0, 0.3, t) * near01(1.0, 0.7, t);
        iceSheet(w, w.at - way * (t - 0.5) * ${f(DRIFT_FOR * DRIFT)} + turn * vec2(3.7, 1.9), 0.30, drift, 0.16, pale,
          runs * shows * near01(0.02, 0.12, w.shore));
      }
    }
    vec3 top = pale;
    if (thaw > 0.0) {
      // rotten ice: grey and wet, with pools of melt on it
      vec4 worn = noiseAt(w.at, 11.0);
      top = mix(top, mix(vec3(0.70, 0.80, 0.83), vec3(0.84, 0.90, 0.92), worn.r), thaw);
      top = mix(top, icePool(w, worn), icePooled(worn, thaw));
    }
    iceSheet(w, w.at, mix(0.62, 0.95, thaw), keep, gap, top, near01(-0.16, -0.06, past) * w.wet);
  }
  if (shut <= 0.0) return;
  // closed ice: dark and clear while it is thin, then pale and full of air
  float thick = near01(0.10, 0.52, past) * (1.0 - 0.45 * thaw);
  vec4 cloud = noiseAt(w.at, 13.0), broad = noiseAt(w.at + 7.3, 31.0);
  vec3 c = mix(w.color * vec3(0.42, 0.50, 0.55) + vec3(0.10, 0.17, 0.20), vec3(0.62, 0.77, 0.83), 0.30 + 0.62 * thick);
  c *= 0.95 + 0.16 * (cloud.r - 0.5) + 0.10 * (broad.g - 0.5);
  // cracks: long ones and the finer ones between them, white with a dark side to them
  vec2 bent = w.at + (cloud.rg - 0.5) * 1.1;
  float fine = near01(0.10, 0.04, w.texel);
  float wide = 1.4 * w.texel;
  float a1 = noiseAt(bent, 47.0).b, a2 = noiseAt(bent * 1.03 + 11.0, 19.0).b, a3 = noiseAt(bent + 0.035, 47.0).b;
  float crack = near01(0.955 - wide * 0.5, 0.99, a1);
  float hair = near01(0.93 - wide, 0.985, a2) * near01(0.40, 0.62, cloud.g) * fine;
  c = mix(c, vec3(0.30, 0.47, 0.56), near01(0.955, 0.99, a3) * (0.30 + 0.5 * thaw) * fine);
  c = mix(c, vec3(0.93, 0.98, 1.0), max(crack * 0.75, hair * 0.55) * (1.0 - 0.4 * thaw));
  // snow lies on it in drifts that the wind has drawn out, bare ice between them
  vec2 q = iceTurned(w.at);
  float bank = 0.20 * near01(0.5, 0.0, w.shore) + (cloud.a - 0.5) * 0.05;
  float lies = iceDrift(q) + bank;
  // a rink is swept, and what was on it lies in a low bank round it
  float swept = 0.0, heap = 0.0, under = 0.0, ragged = 0.44 * (cloud.g - 0.5) + 0.16 * (noiseAt(w.at, 5.0).g - 0.5);
  for (int i = 0; i < ${RINKS}; i++) {
    if (uIceRinks[i].w <= 0.0) continue;
    vec2 to = w.p - uIceRinks[i].xy;
    float past = length(to) - uIceRinks[i].z - 0.30 + ragged;
    swept = max(swept, near01(0.02, -0.02, past) * uIceRinks[i].w);
    heap = max(heap, near01(-0.02, 0.08, past) * near01(0.34, 0.10, past) * uIceRinks[i].w);
    under = max(under, near01(-0.16, -0.01, past) * near01(0.0, 0.7, dot(normalize(to + 0.001), SUN)) * uIceRinks[i].w);
  }
  float want = mix(0.88, 0.40, uIce.z) + 0.42 * thaw;
  float edge = 0.008 + 0.25 * w.texel, held = near01(0.06, 0.22, past);
  float snow = max(near01(want - edge, want + edge, lies), heap) * held * (1.0 - swept);
  // a hand high: it throws a little shade away from the light, and a dusting lies round it
  float shade = near01(want - 0.01, want + 0.02, iceDrift(q + iceTurned(SUN) * 0.10) + bank) * held * (1.0 - swept);
  shade = max(shade, under * swept * held);
  c = mix(c, vec3(0.80, 0.87, 0.91), near01(want - 0.13, want, lies) * held * (0.45 + 0.1 * swept) * (1.0 - 0.7 * swept));
  c = mix(c, c * vec3(0.66, 0.76, 0.84), shade * (1.0 - snow) * 0.75 * fine);
  // the colour of the snow on the land beside it, with soft blue hollows
  vec3 white = mix(vec3(0.872, 0.892, 0.905), vec3(0.775, 0.815, 0.865), near01(0.50, 0.78, noiseAt(q + 5.0, 9.0).r) * 0.75);
  white += clamp(bump(w.at, 5.0) * 0.35, -0.03, 0.05) + 0.05 * heap;
  c = mix(c, white, snow);
  if (thaw > 0.0) {
    vec4 worn = noiseAt(w.at, 11.0);
    c = mix(c, mix(vec3(0.70, 0.80, 0.83), vec3(0.84, 0.90, 0.92), worn.r), thaw * 0.7 * (1.0 - snow));
    c = mix(c, icePool(w, worn), icePooled(worn, thaw) * (1.0 - snow));
  }
  // the edge against the shore is broken and white
  c = mix(c, vec3(0.90, 0.925, 0.94), near01(0.10, 0.015, w.shore + (cloud.a - 0.5) * 0.08) * 0.75);
  lay(w, c, shut * w.wet);
  w.glow *= 1.0 - shut;
}`,
};
