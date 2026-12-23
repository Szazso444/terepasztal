import { BufferImageSource } from 'pixi.js';
import type { WaterPart } from './parts';
import { LENGTH, surge } from './surge';
import { SOFT_LAND, SOFT_SPAN, SURF_RES, shoreExposure } from './surfShore';

/**
 * The waves that run up a shore. A low swell comes in over the shallows, dark before and light
 * behind; it turns white in places first; a thin clear sheet of water slides up the sand behind a
 * narrow lip of foam, stands, and slides back, while the foam it carries stretches, tears and is
 * gone; dark sand is left that dries from the top, with a few flecks on it. Then the water is quiet
 * until the next one.
 *
 * The clock is the one of the rocks (surge.ts): a wave runs down the wind, so it comes to a shore
 * at a slant, and it reaches a rock in the surf as it reaches the shore beside it. Two waves can be
 * in sight at a place, one still coming and one whose water is running back; only one of them has
 * foam. How big they are depends on the wind and on how much open water lies upwind (surfShore.ts):
 * a lee shore, a calm and a harbour have a small, slow lap.
 */
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

let shore: BufferImageSource | null = null;

export const surf: WaterPart = {
  name: 'surf',
  uniforms: () => ({
    // the middle of the view, where the waves are there and the rounds they have run (surge.ts)
    uSurfAt: { value: new Float32Array(4), type: 'vec4<f32>' },
    // seconds of a round, the waves' power, how much of a gale it is
    uSurfForce: { value: new Float32Array([7, 0, 0]), type: 'vec3<f32>' },
  }),
  textures() {
    shore = new BufferImageSource({
      resource: new Uint8Array(4),
      width: 1,
      height: 1,
      format: 'rgba8unorm',
      alphaMode: 'no-premultiply-alpha',
      scaleMode: 'linear',
      addressMode: 'clamp-to-edge',
      autoGarbageCollect: false,
    });
    return { uSurfShore: shore };
  },
  site({ map, field }) {
    if (!shore) return;
    shore.resource = shoreExposure(map, field);
    shore.resize(map.w * SURF_RES, map.h * SURF_RES);
    shore.update();
  },
  update(frame, u) {
    const s = frame.wind.strength,
      at = u.uSurfAt as Float32Array,
      force = u.uSurfForce as Float32Array;
    at[0] = surge.x;
    at[1] = surge.y;
    at[2] = surge.place;
    at[3] = surge.rounds;
    force[0] = surge.round;
    force[1] = Math.pow(Math.min(1, s), 0.6) * smooth(s / 0.15);
    force[2] = smooth((s - 0.5) / 0.35);
  },
  glsl: `
// how big wave \`id\` is at a place along the shore, and how it differs from its neighbour there
vec2 surfShape(vec2 foot, float id) {
  float a = sin(dot(foot, vec2(0.83, 0.61)) + id * 2.4), b = sin(dot(foot, vec2(-1.27, 1.61)) + id * 4.1);
  return vec2(0.90 + 0.17 * a + 0.15 * b, 0.5 + 0.30 * b + 0.20 * sin(dot(foot, vec2(3.1, 2.3)) + a * 2.0 + id));
}
void surf(inout Water w) {
  if (w.far > 4.4 || w.shore < -1.25 || w.river > 0.9 || w.calm > 0.97) return;
  vec4 open = textureLod(uSurfShore, (w.p + 0.5) / uMap, 0.0);
  float line = w.shore > 1.3 ? w.far : w.shore;
  float rim = near01(-2.0, -1.0, w.past);
  // on the water the way to the shore has no ridges; land too small to be told from water by the
  // blurred one lies higher, so that a wave does not go right over it
  float soft = open.a * ${SOFT_SPAN.toFixed(1)} - ${SOFT_LAND.toFixed(1)} - line;
  float u = line + (line > 0.0 ? soft * near01(0.2, 1.1, line) : -1.3 * max(0.0, soft - 0.15) * near01(0.0, 0.35, -line)) * (1.0 - rim);
  vec2 foot = w.p + w.way * u;
  float e = near01(0.15, 0.85, open.r - dot(open.gb * 2.0 - 1.0, uWind.xy)) * uSurfForce.y
    * (1.0 - 0.45 * w.lake) * near01(0.8, 0.0, w.river) * (1.0 - w.calm) * near01(0.5, -0.5, w.past);
  // where a wave breaks, how far up it runs; an islet is too small for a long run
  float gale = uSurfForce.z * e;
  float breaks = 0.14 + 0.80 * e + 1.0 * gale;
  float reach = mix(0.05 + 0.16 * e, 0.12 + 1.12 * e, w.sand) * (1.0 - 0.75 * near01(0.66, 0.88, open.r));
  float up = 2.2 + 0.9 * gale;
  if (u > breaks + 2.4 || u < -1.35 * reach - 0.1) return;

  // seconds since the newest wave broke here, below 0 before it does
  float turn = -(dot(foot - uSurfAt.xy, uWind.xy) + uSurfAt.z) * ${(1 / LENGTH).toFixed(6)} - uSurfAt.w
    + 0.055 * sin(foot.x * 0.71 + 1.3 * sin(foot.y * 0.53)) + 0.040 * sin(foot.y * 1.13 - foot.x * 0.37);
  float every = uSurfForce.x;
  // a round of the clock begins as the wave breaks, here as at a rock; it is seen coming before that
  turn += 2.6 / every;
  float id = floor(turn);
  float age = (turn - id) * every - 2.6;
  vec2 shape = surfShape(foot, mod(id, 64.0)), older = surfShape(foot, mod(id - 1.0, 64.0));
  vec4 grain = noiseAt(w.at, 3.0);
  float ragged = (grain.r - 0.5) * 0.16 * near01(0.0, 0.3, e);
  float run = reach * shape.x, from = breaks * (0.72 + 0.45 * shape.y);
  float q = clamp(age / up, 0.0, 1.0);
  float front = (age < 0.0 ? from - age * (0.42 + 0.25 * e) : mix(from, -run, q * (1.9 - 0.9 * q))) + ragged;

  // the swell before it breaks: its shadow, its dark face, its light back
  float d = u - front;
  float lift = near01(-2.6, -1.3, age) * near01(0.7, -0.1, age) * near01(0.05, 0.4, e) * w.wet * uLife * near01(4.4, 3.4, u);
  if (lift > 0.0 && abs(d) < 0.9) {
    float face = (d + 0.13) / 0.14, back = (d - 0.20) / 0.20, crest = (d - 0.015) / 0.045;
    lay(w, vec3(0.03, 0.33, 0.39), lift * (0.40 * exp(-face * face) + 0.18 * near01(-0.6, -0.15, d) * step(d, 0.0)));
    lay(w, vec3(0.36, 0.80, 0.74), 0.50 * lift * exp(-back * back));
    lay(w, vec3(0.82, 0.97, 0.93), (0.25 + 0.35 * shape.y) * lift * exp(-crest * crest));
  }

  // the wave whose water is on the sand
  bool fresh = age > -0.8;
  float a = fresh ? age : age + every, wave = fresh ? id : id - 1.0;
  if (!fresh) { shape = older; run = reach * shape.x; }
  const float EBB = 3.0;
  float ebb = near01(0.0, 1.0, (a - up * 0.9) / EBB);
  // the edge of its water, and the last of its foam out on the sea: both come in and go out
  float edge = fresh && a < up ? front : -run + ragged + ebb * (run + 0.16);
  float in01 = u - edge;
  float sea = edge + mix(0.30, 0.42 + 0.50 * reach, q) + ebb * 0.55 * reach + 0.12 * (shape.y - 0.5);
  if (!fresh) sea = edge + 0.42 + 1.05 * reach + 0.12 * (shape.y - 0.5);

  if (u < 0.1) {
    float dry = near01(0.10, -0.02, u);
    // wet from the highest line of the water down; it dries unevenly, from the top
    float top = fresh && a < up ? front : -run + ragged;
    float was = -reach * older.x + ragged;
    float mark = a > -0.8 && fresh && a < up ? min(front, was + 0.0) : top;
    float sunk = (fresh && a < up ? every + a : a) - up;
    float damp = near01(mark - 0.015, mark + 0.05, u)
      * (1.0 - 0.75 * near01(0.0, 1.0, (sunk * 0.10 + 0.6 * (grain.g - 0.5)) - 1.1 * (u - mark) / max(reach, 0.1)));
    damp = max(damp, near01(-0.03, 0.02, in01));
    float low = near01(-run, 0.05, u);
    lay(w, mix(vec3(0.29, 0.27, 0.20), mix(vec3(0.56, 0.43, 0.25), vec3(0.36, 0.28, 0.18), low), w.sand), damp * dry * mix(0.36, 0.66, w.sand));
    // the sky in the film of water left on it
    float film = near01(edge - 0.55 * reach, edge, u) * near01(up * 0.8, up + 0.8, a) * near01(up + EBB + 1.2, up + EBB, a);
    lay(w, vec3(0.74, 0.84, 0.86), damp * dry * w.sand * film * (0.10 + 0.34 * near01(0.42, 0.66, grain.r)) * (1.0 - 0.6 * uNight));
    // the wrack the big waves left
    float wrack = near01(0.60, 0.72, grain.a + 0.45 * (grain.g - 0.5)) * near01(0.12, 0.03, abs(u + 1.14 * reach + ragged));
    lay(w, vec3(0.31, 0.23, 0.13), wrack * 0.50 * w.sand * near01(0.10, 0.35, open.r) * near01(0.25, 0.5, reach) * dry);
  }
  float life = uLife * near01(up + EBB + 0.7, up + EBB - 0.9, a) * near01(-0.8, -0.1, a);
  if (life <= 0.0 || in01 < -0.09 || u > sea + 0.5) return;

  // the sheet: clear at its edge, greener where it is deep
  float sheet = near01(0.0, 0.5, in01) * near01(0.75, 0.0, u) * life;
  lay(w, mix(vec3(0.55, 0.77, 0.63), vec3(0.24, 0.67, 0.62), near01(0.05, 0.6, in01)), (0.42 + 0.38 * near01(0.0, 0.7, in01)) * sheet);

  // the foam is carried in and out with the water; its picture is its own for every wave
  float carried = (edge * 0.75 + 0.20 * in01) * near01(0.0, 0.5, e);
  vec2 at = w.at + w.way * carried + vec2(0.618034, 0.754878) * mod(wave, 64.0) * 5.0 + uTime * vec2(0.012, -0.009);
  vec4 cloud = noiseAt(at, 5.0);
  vec2 bent = at + (cloud.rg - 0.5) * 1.1 + (grain.gr - 0.5) * 0.22;
  float wide = noiseAt(bent, 4.6).b, fine = noiseAt(bent * 1.31 + 2.3, 2.1).b;
  // bubbles of every size: here wide ones, there small ones
  float net = mix(wide, fine, near01(0.40, 0.64, cloud.g));
  float k = clamp(in01 / max(sea - edge, 0.1), 0.0, 1.4);
  // it turns white in places first
  float white = near01(-0.7 + 0.9 * shape.y, 0.1 + 0.9 * shape.y, a) * near01(0.02, 0.18, e);
  float old = near01(up * 0.6, up + EBB, a);
  float full = (1.0 - k) + 0.95 * (cloud.r - 0.5) - 0.62 * old;
  float milk = near01(0.05, 0.85, full) * (1.0 - 0.8 * old) * near01(0.0, 0.08, in01);
  float cut = 0.94 - 0.62 * full;
  float thread = near01(cut, cut + 0.17, net) * near01(1.35, 0.85, k + 0.7 * (cloud.g - 0.5)) * near01(0.0, 0.04, in01);
  // the lip: narrow, uneven, thickest as the wave comes down
  float thick = (0.06 + 0.30 * near01(0.32, 0.72, cloud.r)) * (0.75 + 1.1 * near01(1.1, 0.0, a)) * (0.35 + 0.8 * e);
  float lip = near01(thick, thick * 0.35, in01 + 0.10 * (net - 0.5)) * near01(-0.012, 0.018, in01)
    * near01(up + 1.0, up * 0.75, a + 2.2 * (cloud.g - 0.5));
  // drops of foam that have come loose on the sea side
  float loose = near01(0.80, 0.90, fine) * near01(0.52, 0.66, cloud.r) * near01(0.6, 0.9, k) * near01(1.4, 1.0, k);
  float shade = max(thread, lip) * near01(0.02, 0.2, in01);
  lay(w, vec3(0.08, 0.36, 0.38), 0.22 * (1.0 - old) * white * life * near01(cut - 0.28, cut, net) * near01(1.0, 0.5, k) * (1.0 - shade));
  lay(w, vec3(0.72, 0.90, 0.86), 0.46 * milk * white * life);
  lay(w, mix(vec3(0.80, 0.93, 0.90), vec3(0.98, 0.98, 0.95), near01(0.3, 0.9, full + 0.3)), max(thread * (0.92 - 0.35 * old), 0.7 * loose) * white * life);
  lay(w, vec3(1.0, 0.99, 0.96) * (0.90 + 0.10 * near01(0.3, 0.7, cloud.b + grain.r - 0.4)), 0.96 * lip * max(white, 0.35 * near01(0.15, 0.0, e)) * life);
  // the glassy edge before it, with its shadow on the sand, gone in places
  float glass = near01(0.40, 0.62, cloud.g + 0.2 * (grain.r - 0.5)) * life * near01(-0.2, 0.3, a);
  float hem = in01 / (0.018 + 0.022 * cloud.r);
  lay(w, vec3(0.30, 0.25, 0.17), 0.22 * glass * near01(-0.075, -0.012, in01) * step(in01, 0.0) * (1.0 - w.wet));
  lay(w, vec3(0.86, 0.96, 0.94), 0.55 * glass * exp(-hem * hem));
}`,
};
