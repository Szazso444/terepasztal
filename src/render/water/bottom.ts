import type { WaterPart } from './parts';

/**
 * The bottom of the water as it lies there dry: sand off a beach, gravel off a green shore, stone
 * off rock, with sand ripples along the shore, beds of dark weed and scattered stones, lit from
 * the upper left. depth.ts puts the water over it. It leaves `alpha` at 1 on water: near the shore
 * depth.ts lets the painted ground through instead.
 */
export const bottom: WaterPart = {
  name: 'bottom',
  glsl: `
void bottom(inout Water w) {
  w.alpha = w.wet;
  w.color = vec3(0.30, 0.36, 0.30);
  // land has no bottom, and the open sea shows none
  if (w.wet <= 0.0 || w.depth > 0.86) return;
  vec4 broad = noiseAt(w.at, 13.0);
  vec4 fine = noiseAt(w.at + 3.7, 3.1);
  vec3 sand = vec3(0.83, 0.70, 0.45) * (0.93 + 0.14 * broad.r);
  vec3 gravel = vec3(0.50, 0.48, 0.38) * (0.80 + 0.40 * fine.r);
  vec3 stone = vec3(0.44, 0.46, 0.44) * (0.72 + 0.50 * fine.r);
  float out01 = near01(0.0, 2.2, w.far);
  // away from the shore the shelf is sand in every water, muddier in a lake
  vec3 floorColor = mix(sand, vec3(0.62, 0.60, 0.42), w.lake * 0.7);
  vec3 c = sand * w.sand + gravel * w.green + stone * w.rock;
  c = mix(c, floorColor, out01 * 0.75);
  // ripples in the sand run along the shore, bent by the clouds
  float ridge = sin((w.far * 5.2 + broad.g * 5.0 + fine.g * 1.6) * 6.2832);
  c *= 1.0 + 0.05 * ridge * near01(0.40, 0.62, fine.g) * (0.35 + 0.65 * w.sand) * near01(0.06, 0.5, w.far)
    * near01(0.2, 0.05, w.texel);
  // weed in beds with soft rims, more of it off green shores and in lakes
  float weed = near01(0.56, 0.70, broad.g + 0.16 * (fine.g - 0.5) + 0.05 * w.green + 0.04 * w.lake)
    * near01(0.45, 1.3, w.far);
  c = mix(c, vec3(0.17, 0.27, 0.19) * (0.7 + 0.6 * fine.r), weed * 0.80);
  // stones: the insides of some bubbles, lit on the side of the light
  vec4 cell = noiseAt(w.at + (fine.rg - 0.5) * 0.5 + vec2(1.3, 5.9), 6.0);
  float field = near01(0.60, 0.74, broad.r + 0.22 * w.rock + 0.06 * (fine.r - 0.5));
  float inside = near01(0.45, 0.30, cell.b) * field * near01(0.40, 0.60, fine.b) * near01(0.3, 0.9, w.far);
  vec4 lit = noiseAt(w.at + (fine.rg - 0.5) * 0.5 + SUN * 0.06 + vec2(1.3, 5.9), 6.0);
  c = mix(c, vec3(0.34, 0.37, 0.35) * (1.0 + 1.1 * (cell.b - lit.b)), inside * 0.85);
  c *= 1.0 + 0.9 * bump(w.at, 5.0);
  w.color = mix(c, w.color, near01(0.7, 0.86, w.depth));
}`,
};
