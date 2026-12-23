import { BufferImageSource, type TextureSource } from 'pixi.js';
import { DIR_DX, DIR_DY, type Dir } from '../../engine/iso';
import { ICE_STEPS, NEVER, iceOf } from '../../sim/ice';
import { Terrain, type GameMap } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';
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

/** r the frost a point closes at, g and b the way a river runs (0.5 none), a 1 on a river. */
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
      out[o + 3] = dir ? 255 : 0;
    }
  return out;
}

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
  }),
  textures: (): Record<string, TextureSource> => ({
    uIceNeed: picture(new Uint8Array([NEVER, 128, 128, 0]), 1, 1),
  }),
  site({ map }, _uniforms, pictures) {
    const s = pictures.uIceNeed as BufferImageSource;
    s.resource = icePixels(map);
    s.resize(map.w, map.h);
    s.update();
  },
  update(frame, u) {
    const v = u.uIce as Float32Array;
    v[0] = frame.ice.frost;
    v[1] = frame.ice.thaw;
    v[2] = frame.ice.snow;
  },
  mutes: `${PAST}
float iceMutes(in Water w) {
  if (uIce.x <= 0.0) return 0.0;
  vec4 lie;
  return near01(0.0, 0.10, icePast(w, lie));
}`,
  glsl: `${PAST}
// plates of ice: r the distance to the gap round the plate, g its own number, b how it faces the light
vec3 icePlates(vec2 p) {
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
  return vec3(b - a, own, dot(-to / max(a, 0.001), SUN));
}
// a sheet of plates over what is there; keep: share of the plates that are there, gap: how far apart
void iceSheet(inout Water w, vec2 p, float size, float keep, float gap, vec3 top, float a) {
  if (keep <= 0.0 || a <= 0.0) return;
  vec2 bent = p + (noiseAt(p, 3.1).rg - 0.5) * 0.5;
  vec3 plate = icePlates(bent / size);
  float soft = 0.03 + 1.6 * w.texel / size;
  // the last plates are small, what is left in the middle of their place
  float own = gap + 0.55 * near01(keep, keep - 0.5, plate.g);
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
void ice(inout Water w) {
  float frost = uIce.x, thaw = uIce.y;
  if (frost <= 0.0 || w.wet <= 0.0) return;
  vec4 lie;
  float past = icePast(w, lie);
  if (past < -0.45) return;
  float shut = near01(0.05, 0.17, past);
  vec3 pale = mix(vec3(0.74, 0.86, 0.90), vec3(0.90, 0.95, 0.98), uIce.z);
  if (shut < 1.0) {
    // before it freezes the water is dark, heavy and dull
    float chill = near01(-0.30, 0.05, past) * w.wet;
    w.color = mix(w.color, mix(vec3(dot(w.color, vec3(0.3, 0.5, 0.2))), w.color, 0.55) * vec3(0.72, 0.84, 0.92), chill * 0.7);
    vec2 flow = lie.gb * 2.0 - 1.004;
    float runs = min(1.0, length(flow)) * near01(0.2, 0.7, w.river);
    float keep = near01(-0.14, 0.12, past) * 0.92 + thaw * 0.12 * near01(-0.2, 0.0, past);
    float gap = mix(0.20, 0.02, near01(0.0, 0.16, past)) + 0.14 * thaw;
    if (runs > 0.05) {
      // plates adrift: two sheets that go with the river, each fading in as the other goes
      float drift = near01(-0.42, -0.02, past) * (0.42 + 0.30 * thaw);
      vec2 way = flow / max(length(flow), 0.01);
      for (int k = 0; k < 2; k++) {
        float t = fract(uTime / ${f(DRIFT_FOR)} + 0.5 * float(k)), turn = floor(uTime / ${f(DRIFT_FOR)} + 0.5 * float(k));
        float shows = near01(0.0, 0.3, t) * near01(1.0, 0.7, t);
        iceSheet(w, w.at - way * (t - 0.5) * ${f(DRIFT_FOR * DRIFT)} + turn * vec2(3.7, 1.9), 0.30, drift, 0.16, pale,
          runs * shows * near01(0.02, 0.12, w.shore));
      }
    }
    iceSheet(w, w.at, 0.62, keep, gap, pale, near01(-0.16, -0.06, past) * w.wet * (1.0 - shut * 0.0));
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
  vec2 q = vec2(w.at.x * 0.80 + w.at.y * 0.60, (w.at.y * 0.80 - w.at.x * 0.60) * 2.6);
  float lies = 0.62 * noiseAt(q, 21.0).r + 0.38 * noiseAt(q + 3.0, 8.0).g + 0.20 * near01(0.5, 0.0, w.shore);
  float want = mix(0.88, 0.40, uIce.z) + 0.42 * thaw;
  float snow = near01(want - 0.05, want + 0.07, lies) * near01(0.06, 0.22, past);
  float slope = bump(q, 21.0) * 0.9 + bump(w.at, 5.0) * 0.4;
  vec3 white = vec3(0.905, 0.945, 0.985) * (0.97 + clamp(slope, -0.16, 0.12));
  c = mix(c, c * 0.86, near01(want - 0.13, want - 0.03, lies) * (1.0 - snow) * 0.6);
  c = mix(c, white, snow * 0.96);
  if (thaw > 0.0) {
    // melt stands on it
    float pool = near01(0.60 - 0.16 * thaw, 0.70 - 0.12 * thaw, cloud.g * 0.6 + broad.r * 0.4) * thaw;
    c = mix(c, vec3(0.30, 0.61, 0.68), pool * 0.80 * (1.0 - snow));
  }
  // the edge against the shore is broken and white
  c = mix(c, vec3(0.93, 0.965, 0.99), near01(0.10, 0.015, w.shore + (cloud.a - 0.5) * 0.08) * 0.75);
  float grey = dot(c, vec3(0.3, 0.5, 0.2));
  lay(w, c, shut * w.wet);
  w.glow *= 1.0 - shut;
}`,
};
