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
  vec2 uv = (w.p + way * u + 0.5) / uMap;
  vec4 open = textureLod(uSurfShore, uv, 0.0);
  float room = textureLod(uSurfShore, uv + way * 0.95 / uMap, 0.0).a;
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
  // x where the front is, y where the water's edge is, z its age, w its reach
  vec4 wave[3];
  vec4 size[3];
  float wet = 0.0, fresh = 0.0;
  for (int k = 0; k < waves; k++) {
    float id = mod(first - float(k), ${BEATS}.0);
    float age = (f + float(k)) * every - ahead;
    wave[k] = vec4(99.0);
    // it has not come so far in yet, or it has gone and only the sand still shows it
    if (age < -1.0 && u < 0.5 * breaks - 0.8 * e || age > last && u > 0.15) continue;
    vec2 other = fract(vec2(id * 0.618034, id * 0.754878));
    vec4 own = textureLod(uNoise, foot / 15.0 + other, 1.0);
    float big = clamp(0.78 + 2.5 * (own.r - 0.5), 0.18, 1.28);
    float run = reach * big * (1.0 + 0.7 * (own.g - 0.5) + 0.22 * (own.a - 0.5));
    float from = breaks * (0.75 + 0.5 * own.g) + bent;
    float q = clamp(age / up, 0.0, 1.0);
    float x = age < 0.0 ? from - age * (0.30 + 0.30 * e) : mix(from, -run, q * (2.0 - q));
    float back = near01(0.0, 1.0, (age - up) / ebb);
    wave[k] = vec4(x, x + back * (run + 0.10), age, run);
    // its size, how far it has drawn back, its own place in the noise, how much of a line it is
    size[k] = vec4(big, back, id, near01(0.32, 0.62, own.g));
    if (age > 0.0) {
      float dries = mix(x, -0.25 * run, near01(up + 1.0, gone, age));
      wet = max(wet, near01(dries - 0.05, dries + 0.07, u) * (1.0 - 0.35 * near01(4.0, gone, age)) * near01(gone, gone - 1.5, age));
      float dulls = mix(x, 0.05, near01(up + 0.4, up + ebb + 1.0, age));
      fresh = max(fresh, near01(dulls - 0.02, dulls + 0.10, u));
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
  float strong = mix(0.75, 1.0, near01(0.02, 0.30, e)) * uLife * still * near01(0.12, 0.48, straight);
  float brim = min(0.9, breaks * 1.3 + 0.38);
  // the wave before it breaks: its dark face, its light back. Only the newest has not broken yet
  float d = u - wave[0].x;
  float lift = near01(-ahead, -0.35 * ahead, wave[0].z) * (1.0 - near01(-0.1, 1.0, wave[0].z))
    * near01(0.03, 0.35, e) * clamp(size[0].x, 0.0, 1.0) * uLife * w.wet * near01(5.0, 3.8, u) * size[0].w * near01(0.66, 0.95, straight);
  if (lift > 0.0) {
    float broadly = 1.0 + 0.4 * hard;
    float face = (d / broadly + 0.12) / 0.13, crown = (d - 0.02) / (0.05 * broadly), spine = (d / broadly - 0.22) / 0.24;
    lay(w, vec3(0.03, 0.30, 0.38), 0.50 * lift * near01(0.7, -0.8, wave[0].z) * exp(-face * face));
    lay(w, vec3(0.42, 0.80, 0.76), (0.42 - 0.12 * hard) * lift * exp(-spine * spine));
    lay(w, vec3(0.80, 0.95, 0.92), 0.34 * lift * exp(-crown * crown));
  }
  // the foam here is that of the newest wave whose front has passed; what the one before it left
  // is gone by the time the new one is white
  int now = waves - 1;
  for (int k = waves - 2; k >= 0; k--) {
    float past = u - wave[k].x;
    if (past < -0.05) continue;
    if (wave[k].z > -0.5) now = k;
    else strong *= 1.0 - near01(-1.3, -0.5, wave[k].z) * near01(-0.05, 0.05, past);
  }
  float age = wave[now].z, run = wave[now].w, big = size[now].x, back = size[now].y;
  d = u - wave[now].x;
  float deep = laceDeep * big * (0.35 + 0.65 * near01(-0.6, 1.9, age)) * (1.0 + 0.5 * back);
  if (d < -0.06 || age < -1.0 || age > last || d > deep && u > brim) return;
  // the water on the sand, clear at its edge
  float in01 = u - wave[now].y;
  float sheet = near01(-0.01, 0.40, in01) * near01(brim, 0.25 * brim, u) * near01(-0.3, 0.3, age)
    * mix(1.0, near01(0.55, 0.93, straight), near01(0.0, 0.3, u))
    * (1.0 - near01(up + ebb * 0.6, up + ebb * 1.2, age));
  lay(w, mix(vec3(0.36, 0.70, 0.66), vec3(0.58, 0.74, 0.60), near01(0.8, 4.5, age)), 0.62 * sheet * strong);
  // the lace lies still in the front's own measure, stretched as it runs, then drawn back
  float rest = run + 0.30;
  float lace = d - back * rest * 0.42 * near01(0.0, 1.7 * rest, d);
  lace /= 1.0 + 0.35 * near01(0.0, up, age);
  vec2 at = foot - way * lace + vec2(0.618034, 0.754878) * mod(size[now].z, 64.0) * 5.0;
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
