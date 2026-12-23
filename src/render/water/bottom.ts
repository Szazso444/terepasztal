import { BufferImageSource } from 'pixi.js';
import { FLOOR_RES, SHEET_H, SHEET_W, STONES_RES, floorPixels, stonesPixels } from './bottomPaint';
import type { WaterPart } from './parts';

/**
 * The bottom of the water as it lies there: sand with ripples, mud and gravel off a green shore,
 * beds of dark weed, blocks of stone in groups, lit from the upper left, each with its shade. All of
 * it is painted beforehand on two sheets (bottomPaint.ts) and seen through the moving water, which
 * bends it a little. depth.ts puts the water over it. It leaves `alpha` at 1 on water: near the
 * shore depth.ts lets the painted ground through instead.
 *
 * For depth.ts it also leaves `bottomRise`, how far what stands here reaches up toward the top, and
 * `bottomBroad`, the clouds it laid the stones and the weed out by.
 */
/** The depth from which nothing of the bottom shows. */
export const BOTTOM_ENDS = 0.93;

const f = (n: number) => n.toFixed(5);
const sheet = (made: { pixels: Uint8Array; w: number; h: number }) =>
  new BufferImageSource({
    resource: made.pixels,
    width: made.w,
    height: made.h,
    format: 'rgba8unorm',
    alphaMode: 'no-premultiply-alpha',
    scaleMode: 'linear',
    // the zoom has a few fixed steps: no need to blend between two sizes
    mipmapFilter: 'nearest',
    addressMode: 'repeat',
    autoGenerateMipmaps: true,
    autoGarbageCollect: false,
  });

export const bottom: WaterPart = {
  name: 'bottom',
  textures: () => ({ uBottomStones: sheet(stonesPixels()), uBottomFloor: sheet(floorPixels()) }),
  glsl: `
float bottomRise = 0.0;
vec4 bottomBroad = vec4(0.5);
// surface.ts: the waves over this point, which bend what is seen through them
vec4 surfaceSwell, surfaceCrest;
void surfaceLook(in Water w);
void bottom(inout Water w) {
  w.alpha = w.wet;
  w.color = vec3(0.30, 0.40, 0.36);
  surfaceLook(w);
  if (w.wet <= 0.0 || w.depth > 0.998) return;
  vec4 broad = bottomBroad = noiseAt(w.at, 16.0);
  // land has no bottom, a river has its painted one, and the open sea shows none
  if (w.depth > ${f(BOTTOM_ENDS)} || w.river > 0.99) return;
  vec2 bend = vec2(surfaceSwell.r + surfaceCrest.a - 1.0, surfaceSwell.r - 0.5);
  // on the sheets: right on the screen is +x, down it +y, in world pixels
  vec2 q = vec2(w.at.x - w.at.y, 0.5 * (w.at.x + w.at.y)) * 32.0 + bend * vec2(6.0, 5.0) * near01(0.0, 0.5, w.depth);
  q /= vec2(${f(SHEET_W)}, ${f(SHEET_H)});
  float lod = -log2(uZoom);
  vec4 stone = textureLod(uBottomStones, q, max(0.0, lod + ${f(Math.log2(STONES_RES))}));
  vec4 ground = textureLod(uBottomFloor, q, max(0.0, lod + ${f(Math.log2(FLOOR_RES))}));
  float out01 = near01(0.0, 2.0, w.far);
  vec3 c = vec3(0.87, 0.77, 0.55) * w.sand + vec3(0.47, 0.47, 0.33) * w.green + vec3(0.50, 0.51, 0.46) * w.rock;
  // away from the shore the shelf is mostly sand in every water
  c = mix(c, vec3(0.82, 0.76, 0.57), out01 * (0.80 - 0.30 * w.green));
  c *= (0.90 + 0.20 * broad.r) * (1.0 + 1.15 * (ground.b - 0.5) * near01(0.02, 0.4, w.shore));
  c = mix(c, vec3(0.93, 0.90, 0.78), ground.a * 0.5);
  // beds of weed, more of them off a green shore; between the blades the bed itself is dark
  float bed = broad.g + 0.10 * w.green - 0.05 * w.sand * (1.0 - out01);
  float weed = near01(0.55, 0.66, bed) * near01(0.35, 1.0, w.far);
  float blades = weed * ground.r;
  c = mix(c, vec3(0.17, 0.25, 0.16), weed * 0.62);
  c = mix(c, mix(vec3(0.06, 0.13, 0.10), vec3(0.33, 0.43, 0.20), ground.g), blades * 0.92);
  // blocks in groups: many off rock, some off a green shore, few on the sand
  float rocky = 0.38 + 0.34 * w.rock + 0.06 * w.green + 1.9 * (broad.r - 0.45);
  float here = near01(stone.b - 0.03, stone.b + 0.05, rocky) * near01(0.45, 0.7, w.far);
  c *= 1.0 - 0.62 * stone.a * here;
  float cover = near01(0.02, 0.25, stone.g) * here;
  vec3 block = mix(vec3(0.03, 0.06, 0.07), vec3(0.50, 0.53, 0.45), stone.r);
  c = mix(c, block * mix(vec3(0.82, 1.0, 0.80), vec3(1.0), broad.g), cover);
  bottomRise = max(cover * (0.45 + 0.55 * stone.g), max(0.45 * blades, 0.25 * weed));
  w.color = c;
}`,
};
