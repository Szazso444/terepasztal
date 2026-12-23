import { BufferImageSource } from 'pixi.js';
import {
  FLOOR_RES,
  GROUP_GRID,
  GROUP_REACH,
  SHEET_H,
  SHEET_W,
  STONES_RES,
  floorPixels,
  groupsPixels,
  stonesPixels,
  type Sheet,
} from './bottomPaint';
import { FAR } from './field';
import type { WaterPart } from './parts';

/**
 * The bottom of the water as it lies there: the beach's own sand with its grain and pebbles, gravel
 * off a green shore, beds of dark weed, blocks of stone in groups, lit from the upper left, each
 * with its shade and the sand heaped against it. A river has gravel. All of it is painted
 * beforehand on sheets (bottomPaint.ts) and seen through the moving water, which bends it a little
 * and blurs it more and more with depth. depth.ts puts the water over it. It leaves `alpha` at 1 on
 * water: right at the shore depth.ts lets the painted ground through instead.
 *
 * A group of stones is there whole or not at all: what decides is read at its middle.
 *
 * For depth.ts it also leaves `bottomRise`, how far what stands here reaches up toward the top,
 * `bottomWeed`, how thick the weed is, and `bottomBroad`, the clouds it laid it all out by.
 */
/** The depth from which nothing of the bottom shows. */
export const BOTTOM_ENDS = 0.93;

const f = (n: number) => n.toFixed(5);
const sheet = (made: Sheet) =>
  new BufferImageSource({
    resource: made.pixels,
    width: made.w,
    height: made.h,
    format: 'rgba8unorm',
    alphaMode: 'no-premultiply-alpha',
    scaleMode: 'linear',
    addressMode: 'repeat',
    autoGenerateMipmaps: true,
    autoGarbageCollect: false,
  });

export const bottom: WaterPart = {
  name: 'bottom',
  textures: () => ({
    uBottomStones: sheet(stonesPixels()),
    uBottomFloor: sheet(floorPixels()),
    uBottomGroups: sheet(groupsPixels()),
  }),
  glsl: `
float bottomRise = 0.0, bottomWeed = 0.0;
vec4 bottomBroad = vec4(0.5);
// surface.ts: the waves over this point, which bend what is seen through them
vec4 surfaceSwell, surfaceCrest;
void surfaceLook(in Water w);
// the clouds, their lattice turned off the tiles' axes, or a bed of weed ends along a tile's side
vec4 bottomClouds(vec2 at) { return noiseAt(vec2(0.8 * at.x + 0.6 * at.y, 0.8 * at.y - 0.6 * at.x), 12.8); }
void bottom(inout Water w) {
  w.alpha = w.wet;
  w.color = vec3(0.30, 0.40, 0.36);
  surfaceLook(w);
  if (w.wet <= 0.0 || w.depth > 0.998) return;
  vec4 broad = bottomBroad = bottomClouds(w.at);
  // land has no bottom, and the open sea shows none
  if (w.depth > ${f(BOTTOM_ENDS)}) return;
  vec2 bend = vec2(surfaceSwell.r + 0.25 * surfaceCrest.a - 0.625, surfaceSwell.r - 0.5);
  // on the sheets: right on the screen is +x, down it +y, in world pixels
  const vec2 SIZE = vec2(${f(SHEET_W)}, ${f(SHEET_H)});
  vec2 flat_ = vec2(w.at.x - w.at.y, 0.5 * (w.at.x + w.at.y)) * 32.0;
  vec2 q = (flat_ + bend * vec2(8.0, 6.0) * near01(0.05, 0.6, w.depth)) / SIZE;
  float blur = 4.2 * near01(0.16, 0.85, w.depth) * w.depth - log2(uZoom);
  vec4 stone = textureLod(uBottomStones, q, max(0.0, blur + ${f(Math.log2(STONES_RES))}));
  vec4 ground = textureLod(uBottomFloor, q, max(0.0, blur + ${f(Math.log2(FLOOR_RES))}));
  // the sand of the beach, as the painter has it; gravel and mud; the grit under a rock
  vec3 sand = vec3(0.815, 0.720, 0.480);
  vec3 c = sand * w.sand + vec3(0.47, 0.46, 0.33) * w.green + vec3(0.50, 0.50, 0.44) * w.rock;
  float out01 = near01(0.1, 2.0, w.far) * (1.0 - w.river);
  c = mix(c, vec3(0.80, 0.735, 0.54), out01 * (0.80 - 0.30 * w.green));
  c = mix(c, vec3(0.45, 0.43, 0.31), near01(0.2, 0.8, w.river));
  // wet, it is darker than the beach
  c *= vec3(0.86, 0.87, 0.86) * (0.90 + 0.20 * broad.r) * (1.0 + 1.25 * (ground.b - 0.5));
  // pebbles, each darker than the sand on one side and lighter on the other
  float pebble = near01(0.08, 0.2, ground.a);
  c = mix(c, c * (0.42 + 0.92 * ground.a), pebble * (0.75 + 0.25 * w.river));
  // beds of weed, more of them off a green shore; between the blades the bed itself is dark
  float bed = broad.g + 0.10 * w.green - 0.05 * w.sand * (1.0 - out01) + 0.22 * (ground.b - 0.5) + 0.05 * (broad.r - 0.5);
  float weed = bottomWeed = near01(0.55, 0.70, bed) * near01(0.5, 1.4, w.far) * (1.0 - w.river);
  float blades = near01(0.30, 0.75, weed + 0.35 * ground.r) * ground.r * near01(0.05, 0.5, weed);
  c = mix(c, vec3(0.25, 0.29, 0.18), weed * 0.55);
  c = mix(c, mix(vec3(0.05, 0.10, 0.07), vec3(0.36, 0.42, 0.18), ground.g), blades * 0.72);
  // blocks in groups: many off rock, some off a green shore, few on the sand
  if (stone.g + stone.a + stone.b > 0.01) {
    vec4 group = textureLod(uBottomGroups, flat_ / SIZE, 0.0);
    vec2 to = (group.rg - 0.5) * ${f(2 * GROUP_REACH)} / vec2(32.0, 16.0);
    vec2 middle = floor((w.at + 0.5 * vec2(to.y + to.x, to.y - to.x)) * ${f(GROUP_GRID)} + 0.5) / ${f(GROUP_GRID)};
    float rocky = 0.36 + 0.34 * w.rock + 0.06 * w.green + 1.9 * (bottomClouds(middle).r - 0.45);
    vec4 there = textureLod(uNear, waterField(middle - uOrigin), 0.0);
    // the whole group clear of the shore and of a river's way
    float here = near01(-0.04, 0.05, rocky - group.b) * near01(0.0, 0.5, there.g * ${f(FAR)} - 0.12 - group.a * ${f(GROUP_REACH / 32)})
      * near01(0.10, 0.02, there.a);
    // sand lies heaped against the foot, pale, over weed too
    float heap = stone.b * here * (1.0 - 0.5 * w.rock);
    c = mix(c, vec3(0.84, 0.775, 0.57) * (1.0 + 0.8 * (ground.b - 0.5)), heap * 0.55);
    c *= 1.0 - vec3(0.72, 0.62, 0.52) * stone.a * here;
    float cover = near01(0.05, 0.30, stone.g) * here;
    float lit = near01(0.12, 0.92, stone.r);
    // pale in the clear shallows, and further down darker than the sand about it
    vec3 block = mix(vec3(0.055, 0.080, 0.090), vec3(0.50, 0.51, 0.40) * (1.0 - 0.32 * near01(0.22, 0.42, w.depth)), lit);
    // weed grows on the shaded and the lower parts
    block = mix(block, block * vec3(0.72, 0.98, 0.62), near01(0.95, 0.45, stone.g) * broad.g);
    c = mix(c, block, cover);
    bottomRise = cover * stone.g;
  }
  w.color = c;
}`,
};
