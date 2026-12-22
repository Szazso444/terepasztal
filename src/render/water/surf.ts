import type { WaterPart } from './parts';

/**
 * The waves that run up a shore: their foam, the wet sand they leave, the tide line. Not drawn yet:
 * waterMotion.ts still lays its lace on the shore (`drawShore`), which goes when this part draws
 * it.
 *
 * What it needs is in `w`: `shore` (below 0 is the sand it runs up), `way` (toward the shore, so
 * its product with `uWind.xy` says whether the waves run at it), `far`, `sand` and `rock`, the web
 * of bubbles in `noiseAt(..).b`, and `lay`, which works on land too.
 */
export const surf: WaterPart = {
  name: 'surf',
  glsl: `
void surf(inout Water w) {}`,
};
