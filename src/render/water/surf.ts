import { BufferImageSource } from 'pixi.js';
import type { WaterPart } from './parts';
import { shoreExposure } from './surfShore';

/**
 * The waves that run up a shore. Each rises over the shelf as a dark line with a light back,
 * breaks, runs up the sand in about two seconds as a white front with a lace of foam behind it,
 * stands, and draws back more slowly; the lace opens and thins, and some of it stays on the wet
 * sand with a line of bubbles at the highest reach. The sand is dark where the water was, shines
 * while it is fresh, and dries from the top. A line of wrack lies at the reach of the big waves.
 *
 * All of it follows from one number, the beat: `uSurfBeat.x` counts waves, and each stretch of
 * shore is a little ahead of its neighbour or behind it, so a front comes in slanting and in
 * lengths. A wave is known by the whole number of its beat, from which its size and its shape
 * along the shore follow; two of them show at a place at any time, one coming and one drawing back,
 * and three in a gale. How big they are depends on the wind and on how much open water lies upwind
 * (surfShore.ts): a lee shore and a calm have a small, slow lap.
 */
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** Seconds a wave runs up, and draws back. */
const UP = 2.2,
  BACK = 3.6;
/** Beats after which the count starts again; far more than a shot of waves anyone compares. */
const BEATS = 1024;

let shore: BufferImageSource | null = null;
let beat = 6;

export const surf: WaterPart = {
  name: 'surf',
  uniforms: () => ({
    // the beat, seconds between two waves, seconds a wave is seen before it breaks, their power
    uSurfBeat: { value: new Float32Array([6, 6, 3, 0]), type: 'vec4<f32>' },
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
  site({ map }) {
    if (!shore) return;
    shore.resource = shoreExposure(map);
    shore.resize(map.w, map.h);
    shore.update();
  },
  update(frame, u) {
    const s = frame.wind.strength,
      gale = smooth((s - 0.5) / 0.35),
      every = 5.4 + 1.2 * s - 2 * gale,
      out = u.uSurfBeat as Float32Array;
    beat = (beat + frame.dt / every) % BEATS;
    out[0] = beat;
    out[1] = every;
    out[2] = 2.8 + 0.8 * gale;
    out[3] = Math.pow(Math.min(1, s), 0.6) * smooth(s / 0.15);
  },
  glsl: `
const float SURF_UP = ${UP.toFixed(2)};
const float SURF_BACK = ${BACK.toFixed(2)};
void surf(inout Water w) {
  if (w.far > 5.0 || w.shore < -1.3 || w.river > 0.95) return;
  float u = mix(w.shore, w.far, near01(1.1, 1.4, w.shore));
  float straight = length(w.way);
  vec2 way = w.way / max(straight, 0.25);
  vec2 foot = w.at + way * u;
  // read a tile up the land, where the picture has what its shore has and says whether sand goes on
  vec4 open = textureLod(uSurfShore, (w.p + way * (u + 0.95) + 0.5) / uMap, 0.0);
  float room = open.a;
  float still = 1.0 - near01(0.0, 0.8, w.river);
  float e = near01(0.28, 0.95, open.r - dot(open.gb * 2.0 - 1.0, uWind.xy))
    * uSurfBeat.w * (1.0 - 0.45 * w.lake) * near01(0.15, 0.6, straight) * still;
  float hard = near01(0.55, 0.85, uWind.z) * e;
  // how far up it runs, where it breaks, how deep its foam lies behind it
  float reach = mix(0.05 + 0.12 * e, (0.13 + 0.85 * e) * (0.30 + 0.70 * near01(0.05, 0.75, room)), w.sand);
  float breaks = 0.10 + 0.85 * e + 1.2 * hard;
  float laceDeep = 0.14 + 2.1 * e;
  // in a hard wind it breaks far out and takes longer to come in, and the next is close behind
  float up = SURF_UP + 1.7 * hard, ebb = SURF_BACK - 0.5 * hard, last = up + ebb * 1.55;
  float every = uSurfBeat.y, ahead = uSurfBeat.z;
  // two waves show at a place; in a gale they follow so close that there are three
  float gale = near01(0.5, 0.85, uWind.z), gone = (2.0 + gale) * every - ahead;
  int waves = gale > 0.0 ? 3 : 2;
  // past the furthest a wave shows, and above all it wets, there is nothing to do
  if (u > breaks * 1.3 + (e > 0.03 ? ahead * 0.62 + 0.9 + 0.8 * hard : 0.4) || u < -2.1 * reach - 0.2) return;

  vec4 stretch = textureLod(uNoise, foot / 53.0, 2.0);
  float f = uSurfBeat.x + (stretch.r - 0.5) * 1.5;
  float first = floor(f);
  f -= first;
  // out from the shore a wave follows it less and less closely
  float bent = 1.2 * (stretch.g - 0.5) * near01(0.2, 2.0, u);
  // the wave whose foam lies here: the newest whose front has passed, else the oldest. What the
  // one before it left is gone by the time the new one is white
  bool found = false;
  float x = 0.0, age = 0.0, run = 0.0, big = 0.0, own = 0.0, faded = 1.0;
  float wet = 0.0, fresh = 0.0;
  for (int k = 0; k < waves; k++) {
    float id = mod(first - float(k), ${BEATS}.0);
    float a = (f + float(k)) * every - ahead;
    vec4 shape = textureLod(uNoise, foot / 15.0 + fract(vec2(id * 0.618034, id * 0.754878)), 1.0);
    // its size, its reach and the line where it breaks, and where its front is now
    float size = clamp(0.78 + 2.5 * (shape.r - 0.5), 0.18, 1.28);
    float far = reach * size * (1.0 + 0.7 * (shape.g - 0.5) + 0.22 * (shape.a - 0.5));
    float from = breaks * (0.75 + 0.5 * shape.g) + bent;
    float q = clamp(a / up, 0.0, 1.0);
    float front = mix(from, -far, q * (2.0 - q)) + max(-a, 0.0) * (0.30 + 0.30 * e);
    float past = u - front;
    if (k == 0) {
      // before it breaks: its dark face, its light back
      float lift = near01(-ahead, -0.35 * ahead, a) * (1.0 - near01(-0.1, 1.0, a))
        * near01(0.03, 0.35, e) * min(size, 1.0) * uLife * w.wet * near01(5.0, 3.8, u) * near01(0.32, 0.62, shape.g) * near01(0.66, 0.95, straight);
      float broadly = 1.0 + 0.4 * hard;
      float face = (past / broadly + 0.12) / 0.13, crown = (past - 0.02) / (0.05 * broadly), spine = (past / broadly - 0.22) / 0.24;
      lay(w, vec3(0.03, 0.30, 0.38), 0.50 * lift * near01(0.7, -0.8, a) * exp(-face * face));
      lay(w, vec3(0.42, 0.80, 0.76), (0.42 - 0.12 * hard) * lift * exp(-spine * spine));
      lay(w, vec3(0.80, 0.95, 0.92), 0.34 * lift * exp(-crown * crown));
    }
    if (a > 0.0) {
      float dries = mix(front, -0.25 * far, near01(up + 1.0, gone, a));
      wet = max(wet, near01(dries - 0.05, dries + 0.07, u) * (1.0 - 0.35 * near01(4.0, gone, a)) * near01(gone, gone - 1.5, a));
      float dulls = mix(front, 0.05, near01(up + 0.4, up + ebb + 1.0, a));
      fresh = max(fresh, near01(dulls - 0.02, dulls + 0.10, u));
    }
    if (!found) {
      x = front; age = a; run = far; big = size; own = id;
      found = past > -0.05 && a > -0.5;
      if (!found) faded *= 1.0 - near01(-1.3, -0.5, a) * near01(-0.05, 0.05, past);
    }
  }
  if (u < 0.12) {
    float dry = near01(0.12, 0.0, u);
    vec4 grain = noiseAt(w.at, 3.0);
    // the wrack the big waves left
    float line = abs(u + 1.12 * reach + 0.05 + 0.16 * (stretch.b - 0.5));
    if (line < 0.16 && w.sand > 0.0) {
      float speck = noiseAt(w.at, 4.7).a * 0.7 + grain.a * 0.3;
      float wrack = near01(0.60, 0.74, speck + 0.16 * near01(0.10, 0.0, line) + 0.35 * (grain.g - 0.5) - 0.10)
        * near01(0.16, 0.05, line);
      lay(w, vec3(0.30, 0.22, 0.12), wrack * 0.45 * w.sand * near01(0.10, 0.35, open.r) * near01(0.18, 0.4, reach) * (1.0 - w.wet));
    }
    lay(w, mix(vec3(0.30, 0.27, 0.20), vec3(0.50, 0.37, 0.20), w.sand), wet * dry * mix(0.34, 0.52, w.sand));
    lay(w, vec3(0.70, 0.80, 0.80), fresh * dry * w.sand * (0.06 + 0.24 * near01(0.45, 0.80, grain.r)) * (1.0 - 0.5 * uNight));
  }
  if (uLife <= 0.0) return;
  // where the waves of two shores meet neither is whole
  float strong = mix(0.75, 1.0, near01(0.02, 0.30, e)) * uLife * still * near01(0.12, 0.48, straight) * faded;
  float brim = min(0.9, breaks * 1.3 + 0.38);
  float d = u - x, back = near01(0.0, 1.0, (age - up) / ebb);
  float deep = laceDeep * big * (0.35 + 0.65 * near01(-0.6, 1.9, age)) * (1.0 + 0.5 * back);
  if (d < -0.06 || age < -1.0 || age > last || d > deep && u > brim) return;
  // the water on the sand, clear at its edge
  float in01 = d - back * (run + 0.10);
  float sheet = near01(-0.01, 0.40, in01) * near01(brim, 0.25 * brim, u) * near01(-0.3, 0.3, age)
    * mix(1.0, near01(0.55, 0.93, straight), near01(0.0, 0.3, u))
    * (1.0 - near01(up + ebb * 0.6, up + ebb * 1.2, age));
  lay(w, mix(vec3(0.36, 0.70, 0.66), vec3(0.58, 0.74, 0.60), near01(0.8, 4.5, age)), 0.62 * sheet * strong);
  // the lace lies still in the front's own measure, stretched as it runs, then drawn back
  float rest = run + 0.30;
  float lace = d - back * rest * 0.42 * near01(0.0, 1.7 * rest, d);
  lace /= 1.0 + 0.35 * near01(0.0, up, age);
  vec2 at = foot - way * lace + vec2(0.618034, 0.754878) * mod(own, 64.0) * 5.0;
  vec4 cloud = noiseAt(at, 7.0);
  at += (cloud.rg - 0.5) * 0.50;
  float cells = noiseAt(at, 3.3).b, froth = noiseAt(at + 2.3, 1.5).b;
  float net = cells * 0.74 + froth * 0.36;
  // thick at the water's edge, which it follows down again, a net of bubbles behind it and where
  // the water has left it, threads at the end; it thins with its age
  float tail = 1.0 - clamp(d / deep, 0.0, 1.0);
  float thick = 0.12 + 0.30 * near01(0.0, 0.55, tail) + 0.62 * near01(0.28 * deep, 0.0, in01) * near01(-0.05, 0.03, in01) + 0.80 * (cloud.r - 0.5);
  thick *= near01(-0.5, 0.6, age) * near01(0.0, 0.35, tail) * near01(-0.02, 0.025, d) * strong
    * (1.0 - 0.50 * near01(0.9, up + ebb, age)) * (1.0 - near01(up + ebb * 0.6, last, age));
  float foam = near01(1.0 - thick - 0.09, 1.0 - thick + 0.11, net) * near01(0.05, 0.20, thick);
  // the water under it is in its shade
  lay(w, vec3(0.10, 0.38, 0.40), 0.30 * near01(0.04, 0.16, e) * near01(0.70 - thick, 1.05 - thick, net) * near01(0.05, 0.3, thick) * near01(-0.02, 0.15, in01));
  // the line of bubbles along the front, which stays where the wave stood, and the clear lip before it
  float rim = d / 0.032, lip = (d + 0.02) / 0.05;
  rim = exp(-rim * rim) * near01(-0.3, 0.2, age) * strong
    * (1.0 - near01(up + 0.5, up + ebb, age)) * near01(0.36, 0.60, cloud.g + 0.30 * near01(0.05, 0.25, e) * near01(3.0, 1.0, age));
  lay(w, vec3(0.80, 0.93, 0.93), 0.35 * exp(-lip * lip) * near01(-0.2, 0.3, age) * near01(up + 1.0, up, age) * strong);
  foam = max(foam * near01(0.04, 0.16, e), rim * 0.8) * mix(0.70, 0.95, near01(0.03, 0.22, e));
  float white = near01(0.10, 0.75, thick) * (0.72 + 0.28 * near01(0.25, 0.65, froth));
  lay(w, mix(vec3(0.72, 0.88, 0.86), vec3(1.0, 0.985, 0.95), white), foam);
}`,
};
