import { BufferImageSource } from 'pixi.js';
import type { GameMap } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';
import type { StandsInWater, WaterPart } from './parts';
import {
  PLUME,
  blankRocks,
  boxOf,
  layRocks,
  layTrees,
  mouthsOf,
  type RockMap,
} from './shoreFoamMap';

/**
 * The water at the rocks and where the rivers come out.
 *
 * What the waves do at the rocks has meshes of its own (rockWater.ts); here lie the pictures it
 * reads. A river's water fans out over the shelf, paler and drawn into streaks, over a bar of gravel
 * with standing ripples on it. The banks of rivers and lakes are bare, damp and ragged at the edge.
 * The trees right by a lake's far shore lie mirrored in it, when the wind is low.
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

/** The rocks as they lie in the picture, for the water at them (rockWater.ts). */
export const rockPicture = () =>
  rocks && rocksSource ? { map: rocks, source: rocksSource } : null;

export const shoreFoam: WaterPart = {
  name: 'shoreFoam',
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
  update(frame) {
    if (seen === frame.standingVersion) return;
    seen = frame.standingVersion;
    follow(frame.standing);
  },
  glsl: `
const vec3 shoreFoamWhite = vec3(0.92, 0.965, 0.95);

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
  // silt begins inside the river, and hides where one blue would meet the other
  lay(w, vec3(0.30, 0.58, 0.55), w.wet * near01(0.95, 0.3, w.river) * near01(0.02, 0.35, w.river) * (0.30 + 0.35 * broad.g));
  // the bar: a bow of sand the river has dropped, cut by its channel
  float bend = 2.25 - 0.9 * side * side + (broad.g - 0.5) * 1.3;
  float bar = near01(0.75, 0.05, abs(out01 - bend)) * near01(0.08, 0.5, abs(side + (broad.g - 0.5) * 0.4) + (fine.r - 0.5) * 0.3)
    * near01(0.12, 0.5, m.r) * w.sea;
  vec3 silt = mix(vec3(0.25, 0.60, 0.60), vec3(0.47, 0.71, 0.60), near01(0.3, 0.75, thread.r));
  lay(w, silt, still * full * (0.40 + 0.34 * near01(0.35, 0.7, thread.r)));
  // gravel and silt, coarser toward the mouth
  float grit = near01(0.55, 0.75, noiseAt(w.at, 1.4).a);
  vec3 bed = mix(vec3(0.62, 0.58, 0.42), vec3(0.82, 0.75, 0.54), near01(0.6, 2.4, out01));
  lay(w, bed * (0.86 + 0.24 * fine.r) * (1.0 - 0.28 * grit), still * bar * 0.62);
  // ripples that stand where the current meets the bar, bowed outward
  float wave = sin((out01 * 2.7 + (broad.r - 0.5) * 1.5 + (fine.g - 0.5) * 0.5 - uTime * 0.07) * 6.2832);
  float over = near01(0.7, 1.3, out01) * near01(3.6, 2.0, out01) * full * near01(0.95, 0.5, abs(side));
  lay(w, vec3(0.07, 0.34, 0.42), still * near01(0.0, -0.9, wave) * over * 0.20);
  float crest = near01(0.62, 0.98, wave) * near01(0.46, 0.60, fine.r + 0.12 * bar);
  lay(w, vec3(0.88, 0.96, 0.93), still * crest * over * (0.26 + 0.34 * w.sea) * uLife);
  // threads of foam the current carries out
  float foam = near01(0.58, 0.78, thread.g) * near01(0.55, 0.9, 1.0 - min(1.0, abs(fine.r - 0.5) * 5.0));
  lay(w, shoreFoamWhite, still * uLife * foam * full * near01(4.4, 1.2, out01) * (0.16 + 0.34 * w.sea));
}

// the trees behind a lake's far shore, soft and broken by the ripples
void shoreFoamMirror(inout Water w) {
  vec4 n = noiseAt(w.at + vec2(uTime * 0.03, 0.0), 2.4);
  vec2 shake = vec2(1.0, -1.0) * (n.r - 0.5) * 0.16;
  float dark = 0.0;
  for (int k = -1; k <= 1; k++)
    dark += textureLod(uShoreFoamRocks, (w.p + shake + float(k) * vec2(0.09) + 0.5) / uMap, 0.0).g / 3.0;
  if (dark <= 0.0) return;
  lay(w, vec3(0.07, 0.25, 0.20), dark * w.lake * w.wet * (0.26 + 0.34 * n.g) * (1.0 - 0.6 * uRain) * (1.0 - 0.7 * near01(0.2, 0.6, uWind.z)));
}

// a bank of earth and gravel, damp and ragged, where grass or stone meets a river or a lake
void shoreFoamBank(inout Water w) {
  float bare = near01(0.25, 0.8, w.green + 0.6 * w.rock) * near01(0.05, 0.4, max(w.river, w.lake) + 0.35 * w.green);
  if (bare <= 0.0) return;
  vec4 broad = noiseAt(w.at, 6.0);
  vec4 fine = noiseAt(w.at + 5.0, 1.3);
  // wide here and gone there, and never along a ruled line
  float reach = 0.30 * near01(0.42, 0.70, broad.r) - 0.02;
  float edge = -w.shore + (fine.r - 0.5) * 0.16 + (broad.g - 0.5) * 0.10;
  float onLand = near01(reach, reach * 0.45, edge) * near01(0.0, 0.05, reach) * near01(-0.10, 0.0, edge);
  vec3 earth = mix(vec3(0.27, 0.26, 0.16), vec3(0.43, 0.39, 0.26), near01(0.02, 0.8 * reach, edge)) * (0.78 + 0.44 * fine.g);
  // pebbles in it
  float grit = near01(0.60, 0.72, fine.a) * near01(0.42, 0.60, broad.b * 0.3 + fine.g);
  earth = mix(earth, vec3(0.55, 0.53, 0.46), grit * 0.55);
  lay(w, earth, onLand * bare * 0.80);
  // it goes on under the water, paler, and spits of it reach out
  float under = near01(0.05 + 0.34 * near01(0.40, 0.68, broad.g), 0.0, w.shore + (fine.r - 0.5) * 0.12) * w.wet;
  lay(w, vec3(0.42, 0.46, 0.32) * (0.8 + 0.4 * fine.g), under * bare * 0.50);
  // a thin broken lap of light on it
  float lap = near01(0.022, 0.0, abs(w.shore - 0.035 - 0.02 * sin(uTime * 0.8 + broad.r * 14.0) + (fine.r - 0.5) * 0.09)) * near01(0.46, 0.60, broad.b * 0.2 + fine.g * 0.9);
  lay(w, vec3(0.78, 0.90, 0.86), lap * bare * 0.42 * uLife);
}

void shoreFoam(inout Water w) {
  if (w.shore < -0.5) return;
  if (abs(w.shore) < 0.5) shoreFoamBank(w);
  if (w.wet <= 0.0) return;
  vec2 uv = (w.p + 0.5) / uMap;
  vec4 mouth = textureLod(uShoreFoamMouths, uv, 0.0);
  if (mouth.r > 0.02) shoreFoamMouth(w, mouth);
  if (w.lake > 0.05 && w.shore < 1.45) shoreFoamMirror(w);
}`,
};
