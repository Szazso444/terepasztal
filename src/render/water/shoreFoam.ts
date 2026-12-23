import { BufferImageSource } from 'pixi.js';
import type { GameMap } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';
import type { StandsInWater, WaterPart } from './parts';
import {
  PLUME,
  REACH,
  ROCKS_RES,
  blankRocks,
  boxOf,
  layRocks,
  layTrees,
  mouthsOf,
  type RockMap,
} from './shoreFoamMap';
import { BURST, LENGTH, surge } from './surge';

/**
 * The water at the rocks and where the rivers come out.
 *
 * A rock goes on dark below the water. In the sea a wave strikes it every few seconds (surge.ts):
 * foam leaps up on the side the wind blows at, runs out as a lace that opens into cells, and trails
 * off in the lee; between two waves a thin broken line stays. In a river and a lake two thin rings
 * go out from it. A river's water fans out over the shelf, paler and drawn into streaks, over a bar
 * of sand with standing ripples on it. The trees of the far shore lie mirrored in quiet water.
 */
/** The part's pictures, while there is a map: swapped as a whole when the terrain changes. */
let rocks: RockMap | null = null,
  rocksSource: BufferImageSource | null = null,
  mouthsSource: BufferImageSource | null = null,
  seen = -1,
  land: LandscapeMap | null = null;

const source = (format: 'rg8unorm' | 'rgba8unorm') =>
  new BufferImageSource({
    resource: new Uint8Array(16),
    width: format === 'rg8unorm' ? 4 : 2,
    height: 2,
    format,
    alphaMode: 'no-premultiply-alpha',
    scaleMode: 'linear',
    addressMode: 'clamp-to-edge',
    autoGarbageCollect: false,
  });
function show(to: BufferImageSource, made: { width: number; height: number; pixels: Uint8Array }) {
  to.resource = made.pixels;
  to.resize(made.width, made.height, 1);
  to.update();
}
/** More changes than this at once, and it is all laid again. */
const FEW = 24;
/** The rocks laid last: one that goes and one that comes are other objects (riverBankView.ts). */
let laid = new Set<StandsInWater>();
function follow(standing: readonly StandsInWater[]) {
  if (!rocks || !land || !rocksSource) return;
  const now = new Set(standing.filter((s) => s.foot)),
    changed = [...now].filter((s) => !laid.has(s)).concat([...laid].filter((s) => !now.has(s))),
    { props } = land as Partial<GameMap>;
  laid = now;
  if (!changed.length) return;
  for (const box of changed.length > FEW
    ? [undefined]
    : changed.map((s) => boxOf(rocks!, s.x, s.y))) {
    layRocks(rocks, standing, box);
    if (props) layTrees(rocks, land, props, box);
  }
  rocksSource.update();
}

export const shoreFoam: WaterPart = {
  name: 'shoreFoam',
  uniforms: () => ({
    // the middle of the view, where the waves are there, and the seconds of a round
    uShoreFoamSurge: { value: new Float32Array(4), type: 'vec4<f32>' },
  }),
  textures() {
    rocksSource = source('rg8unorm');
    mouthsSource = source('rgba8unorm');
    return { uShoreFoamRocks: rocksSource, uShoreFoamMouths: mouthsSource };
  },
  site({ map }) {
    land = map;
    rocks = blankRocks(map);
    show(rocksSource!, rocks);
    show(mouthsSource!, mouthsOf(map));
    seen = -1;
    laid = new Set();
    const { props } = map as Partial<GameMap>;
    if (props) layTrees(rocks, map, props);
  },
  update(frame, u) {
    const at = u.uShoreFoamSurge as Float32Array;
    at[0] = surge.x;
    at[1] = surge.y;
    at[2] = surge.place;
    at[3] = surge.round;
    if (seen === frame.standingVersion) return;
    seen = frame.standingVersion;
    follow(frame.standing);
  },
  glsl: `
const vec3 shoreFoamWhite = vec3(0.92, 0.965, 0.95);
float shoreFoamNear(vec2 p) { return textureLod(uShoreFoamRocks, (p + 0.5) / uMap, 0.0).r; }

// a river's water over the shelf
void shoreFoamMouth(inout Water w, vec4 m) {
  float out01 = m.g * ${PLUME.toFixed(2)}, side = m.b * 2.0 - 1.0;
  float still = w.wet * (1.0 - near01(0.45, 0.95, w.river));
  vec4 broad = noiseAt(w.at + 9.1, 5.0);
  vec4 fine = noiseAt(w.at + 2.0 - uTime * 0.03, 2.3);
  // drawn out along its course, running with it
  float course = side * 1.15 + (broad.r - 0.5) * 0.5;
  vec4 thread = noiseAt(vec2(out01 * 0.22 - uTime * 0.075, course), 1.5);
  float full = near01(0.06, 0.75, m.r + (broad.r - 0.5) * 0.42 + (fine.g - 0.5) * 0.14);
  // the bar: a bow of sand the river has dropped, cut by its channel
  float bend = 2.25 - 0.9 * side * side + (broad.g - 0.5) * 1.3;
  float bar = near01(0.75, 0.05, abs(out01 - bend)) * near01(0.08, 0.5, abs(side + (broad.g - 0.5) * 0.4) + (fine.r - 0.5) * 0.3)
    * near01(0.12, 0.5, m.r) * w.sea;
  vec3 silt = mix(vec3(0.25, 0.60, 0.60), vec3(0.47, 0.71, 0.60), near01(0.3, 0.75, thread.r));
  lay(w, silt, still * full * (0.40 + 0.34 * near01(0.35, 0.7, thread.r)));
  lay(w, vec3(0.80, 0.73, 0.52) * (0.92 + 0.16 * fine.r), still * bar * 0.50);
  // ripples that stand where the current meets the bar, bowed outward
  float wave = sin((out01 * 2.7 + (broad.r - 0.5) * 1.5 + (fine.g - 0.5) * 0.5 - uTime * 0.07) * 6.2832);
  float over = near01(0.7, 1.3, out01) * near01(3.6, 2.0, out01) * full * near01(0.95, 0.5, abs(side));
  lay(w, vec3(0.07, 0.34, 0.42), still * near01(0.0, -0.9, wave) * over * 0.20);
  float crest = near01(0.62, 0.98, wave) * near01(0.46, 0.60, fine.r + 0.12 * bar);
  lay(w, vec3(0.88, 0.96, 0.93), still * crest * over * (0.26 + 0.34 * w.sea) * uLife);
  // threads of foam the current carries out
  float foam = near01(0.60, 0.76, thread.g) * near01(0.45, 0.75, fine.b);
  lay(w, shoreFoamWhite, still * uLife * foam * full * near01(4.4, 1.2, out01) * (0.16 + 0.34 * w.sea));
}

// the trees behind, broken by the ripples
void shoreFoamMirror(inout Water w) {
  float quiet = 1.0 - 0.85 * w.sea;
  vec4 n = noiseAt(w.at + vec2(uTime * 0.03, 0.0), 2.4);
  float shake = sin(w.px.y * 1.15 + uTime * 1.3 + w.px.x * 0.05) * 0.030 + (n.r - 0.5) * 0.14;
  float dark = textureLod(uShoreFoamRocks, (w.p + vec2(shake, -shake) + 0.5) / uMap, 0.0).g;
  // the bank of the far shore itself, a short dark band under it
  float bank = near01(0.35, 1.1, -w.way.x - w.way.y) * near01(0.62, 0.02, w.shore + shake) * (w.green + 0.4 * w.rock);
  dark = max(dark, bank * (0.30 + 0.45 * n.g));
  if (dark <= 0.0) return;
  float band = 0.80 + 0.20 * sin(w.px.y * 1.9 - uTime * 0.9 + n.r * 14.0);
  lay(w, vec3(0.075, 0.215, 0.155), dark * quiet * band * w.wet * 0.62 * (1.0 - 0.5 * uRain));
}

void shoreFoamRock(inout Water w, float near) {
  float d = (1.0 - near) * ${REACH.toFixed(2)};
  float e = ${(1 / ROCKS_RES).toFixed(4)};
  vec2 away = vec2(shoreFoamNear(w.p - vec2(e, 0.0)) - shoreFoamNear(w.p + vec2(e, 0.0)),
    shoreFoamNear(w.p - vec2(0.0, e)) - shoreFoamNear(w.p + vec2(0.0, e)));
  away /= max(length(away), 0.02);
  vec4 n = noiseAt(w.at + uTime * 0.02, 2.2);
  vec4 soft = noiseAt(w.at + 4.0, 3.0);
  // the rock goes on below, toward the camera, in rough steps
  float below = near01(-0.2, 0.7, away.x + away.y);
  float deep = d + (soft.r - 0.5) * 0.22 + (step(0.5, soft.g) - 0.5) * 0.05;
  lay(w, mix(vec3(0.075, 0.20, 0.215), vec3(0.09, 0.33, 0.37), near01(0.02, 0.30, deep)),
    near01(0.38, 0.05, deep) * (0.35 + 0.5 * below) * w.wet * (1.0 - 0.4 * w.river));
  float ragged = d + (n.r - 0.5) * 0.12;
  if (w.sea < 0.98) {
    // quiet water: a line at the foot and rings going out
    float t = fract(uTime * 0.16 + soft.g * 0.7);
    float ring = near01(0.030, 0.0, abs(ragged - 0.055)) * 0.75
      + near01(0.026, 0.0, abs(ragged - 0.09 - 0.20 * t)) * (1.0 - t) * 0.6 * near01(0.36, 0.52, n.g);
    lay(w, vec3(0.74, 0.89, 0.88), ring * (1.0 - w.sea) * w.wet * uLife);
  }
  if (w.sea < 0.02) return;
  float blow = near01(0.03, 0.45, uWind.z);
  float to = dot(w.p - uShoreFoamSurge.xy, uWind.xy) + uShoreFoamSurge.z;
  float t = min(1.0, fract(-to / ${LENGTH.toFixed(2)} + (soft.r - 0.5) * 0.06) / ${BURST.toFixed(2)});
  // 1 on the side the waves come from, 0 in the lee
  float face = 0.5 - 0.5 * dot(away, uWind.xy);
  float open = near01(-0.1, 0.35, w.shore + 0.25);
  // milky water where air was beaten into it
  lay(w, vec3(0.47, 0.79, 0.76), near01(0.62, 0.05, ragged) * (0.22 + 0.36 * face * (1.0 - t)) * blow * w.sea * w.wet * open);
  vec2 q = w.at + (soft.rg - 0.5) * 0.35 + away * t * 0.10;
  float web = noiseAt(q, 2.9).b * 0.75 + noiseAt(q * 1.7 + 3.0, 2.9).b * 0.35;
  // the burst runs out fast, then slows; the lace behind it opens
  float front = (0.13 + 0.56 * sqrt(t)) * mix(0.42, 1.0, face) * (0.45 + 0.75 * blow);
  // the rim follows the bubbles
  float inside = near01(front + 0.04, front - 0.07, ragged + 0.10 * (0.5 - web) + (soft.g - 0.5) * 0.16);
  float fresh = pow(1.0 - t, 1.4);
  float cells = near01(mix(0.20, 0.72, sqrt(t)), mix(0.52, 0.95, t), web);
  float foam = inside * cells * (0.35 + 0.65 * fresh) * mix(0.45, 1.0, face);
  // thick at the rock while it bursts
  foam = max(foam, near01(0.20, 0.04, ragged) * near01(0.35, 0.0, t) * near01(0.35, 0.75, face) * blow);
  // the line that stays at the foot, and the streaks in the lee
  foam = max(foam, near01(0.085, 0.03, ragged) * (0.55 + 0.35 * sin(uTime * 1.3 + soft.r * 9.0)) * near01(0.25, 0.5, n.g + 0.15));
  foam = max(foam, near01(0.75, 0.15, ragged) * (1.0 - face) * near01(0.62, 0.9, web) * 0.5 * blow);
  lay(w, mix(vec3(0.70, 0.87, 0.86), shoreFoamWhite, near01(0.2, 0.7, foam)), foam * w.sea * w.wet * uLife * 0.95);
}

void shoreFoam(inout Water w) {
  vec2 uv = (w.p + 0.5) / uMap;
  vec4 rock = texture(uShoreFoamRocks, uv);
  vec4 mouth = texture(uShoreFoamMouths, uv);
  if (w.wet <= 0.0) return;
  if (mouth.r > 0.02) shoreFoamMouth(w, mouth);
  if (w.sea < 0.95 && w.shore < 1.45) shoreFoamMirror(w);
  // past three quarters of the reach nothing of it shows
  if (rock.r > 0.23) shoreFoamRock(w, rock.r);
}`,
};
