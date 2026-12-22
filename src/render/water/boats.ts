import type { WaterPart } from './parts';

/**
 * The water about the boats and the harbour: wakes, shadows on the bottom, foam at the piles. Not
 * drawn yet. `frame.afloat` has `afloatCount` boats and birds in view, each with its place,
 * heading, speed and size: write them into a uniform array (`{ value: new Float32Array(4 * N),
 * type: 'vec4<f32>', size: N }`). `frame.standing` has the harbours' piles.
 */
export const boats: WaterPart = {
  name: 'boats',
  glsl: `
void boats(inout Water w) {}`,
};
