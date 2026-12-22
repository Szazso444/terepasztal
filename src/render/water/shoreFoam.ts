import type { WaterPart } from './parts';

/**
 * Foam round stones and at river mouths and falls. Not drawn yet. `frame.standing` lists the stones
 * that stand in the water with `standingVersion` to know when it changed: draw them into a small
 * picture of your own (tiles, like the field's) and read it here. A mouth is where `w.river` is
 * between 0 and 1.
 */
export const shoreFoam: WaterPart = {
  name: 'shoreFoam',
  glsl: `
void shoreFoam(inout Water w) {}`,
};
