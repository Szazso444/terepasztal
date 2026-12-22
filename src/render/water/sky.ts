import type { WaterPart } from './parts';

/**
 * What the sky and the lamps do to the water: dusk, the moon's path, lamps drawn out downward,
 * rain. Not drawn yet; waterMotion.ts still draws the rings of the rain. `uNight`, `uTint`, `uRain`
 * and `uTime` are there, `frame.afloat` has the boats' lanterns. Light goes into `w.glow`; for a
 * light brighter than the night lets through see `light` in shader.ts.
 */
export const sky: WaterPart = {
  name: 'sky',
  glsl: `
void sky(inout Water w) {}`,
};
