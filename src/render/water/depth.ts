import type { WaterPart } from './parts';

/**
 * The water over the bottom. At the edge it is a film over the beach's own sand, wet ochre, then
 * grey-green, pale jade, turquoise, a middle blue at the shelf's rim and navy off it. How wide each
 * stretch is differs from place to place (field.ts, and the clouds here): there is no band drawn
 * round the shore. What lies on the bottom loses its contrast first, then its red, then its edge
 * (bottom.ts blurs it), and paler bars of sand and greyer beds of weed keep the shelf from being
 * one colour. Sunlight plays on the shallows. All still water has these colours, a lake too: it is
 * only shallower. A river has the same water over its own gravel, clear at its sides and deep down
 * its middle, and a little of its painted streaks shows through.
 *
 * It leaves `depthPatch`, the broad slow clouds, for surface.ts.
 */
export const depth: WaterPart = {
  name: 'depth',
  glsl: `
float depthPatch = 0.5;
void depth(inout Water w) {
  if (w.wet <= 0.0) return;
  // one look for all that is broad: patches of current, the rim's fingers, how steep it falls
  vec4 slow = noiseAt(w.at + uTime * vec2(0.010, -0.006), 64.0);
  depthPatch = slow.r;
  float patchy = slow.r - 0.5;
  float d = w.depth;
  if (d < 0.998) {
    float ragged = 0.9 * (slow.g - 0.5) + 0.50 * (0.5 - bottomBroad.r) + 0.12 * (bottomBroad.a - 0.5);
    d = clamp(d + ragged * 0.60 * near01(0.15, 0.62, d) * near01(1.0, 0.90, d), 0.0, 1.0);
    // the rim falls off steeply here and runs out slowly there
    float steep = mix(0.5, 1.4, near01(0.30, 0.70, slow.r));
    d = mix(d, clamp(0.76 + (d - 0.76) * steep, 0.0, 1.0), near01(0.40, 0.70, d) * near01(1.0, 0.94, d));
    // bars of clean sand where no weed grows
    d *= 1.0 - 0.45 * near01(0.46, 0.26, bottomBroad.g) * near01(0.10, 0.32, d) * near01(0.92, 0.66, d);
  }
  d = mix(d, 0.62 * near01(-0.04, 0.44, w.shore), w.river);
  vec3 water = mix(vec3(0.50, 0.665, 0.56), vec3(0.22, 0.575, 0.555), near01(0.05, 0.36, d));
  water = mix(water, vec3(0.065, 0.435, 0.485), near01(0.34, 0.66, d));
  water = mix(water, vec3(0.050, 0.310, 0.435), near01(0.62, 0.82, d));
  water = mix(water, vec3(0.055, 0.190, 0.305), near01(0.80, 1.0, d));
  // greyer over weed, and the open water in broad stretches, darker and bluer or lighter and greener
  water = mix(water, vec3(0.115, 0.325, 0.325), 0.42 * bottomWeed * near01(0.9, 0.6, d));
  water *= 1.0 + patchy * vec3(0.55, 0.75, 0.45) * near01(0.35, 0.9, d);
  vec3 c = water;
  if (d < 0.93) {
    vec3 ground = w.color;
    float shallow = near01(0.50, 0.10, d) * near01(0.03, 0.12, d) * (1.0 - uNight) * (1.0 - w.river) * uLife;
    if (shallow > 0.0) {
      // light on the bottom: a web that drifts one way while the waves over it bend it another,
      // here and there, not everywhere
      vec2 q = w.at + (bottomBroad.rg - 0.5) * 1.6 + uTime * vec2(0.030, 0.018)
        + (vec2(surfaceSwell.r, surfaceCrest.a) - 0.5) * 0.55;
      float web = noiseAt(q, 5.5).b;
      ground += vec3(0.95, 0.95, 0.70) * near01(0.55, 1.0, web) * 0.15 * shallow
        * near01(0.40, 0.66, bottomBroad.a * 0.3 + slow.g * 0.7) * (1.0 - 0.7 * uRain);
    }
    float over = d * (1.0 - 0.42 * bottomRise);
    float cover = mix(1.0 - exp(-(over + 0.03) * 2.9), 1.0, near01(0.60, 0.93, d));
    c = mix(ground * exp(-over * vec3(4.4, 1.0, 1.0)), water, cover);
  }
  // at the edge the painted ground itself shows, wet and darker, and turns into the bottom here
  float foot = near01(0.16, 0.0, w.shore);
  c *= mix(vec3(0.95, 0.98, 0.97), vec3(0.70, 0.74, 0.74), foot);
  float clear = max(near01(-0.02, 0.36, w.shore), 0.66 * foot);
  // past the map's outline there is no painted ground to show
  clear = max(clear, near01(-0.35, -0.05, w.past));
  // in a river and at its mouth the painter has water: a little of its streaks, none of its bank
  clear = mix(clear, mix(0.40, 0.90, near01(0.0, 0.12, w.shore)), near01(0.0, 0.3, w.river));
  w.color = c;
  w.alpha = w.wet * clear;
}`,
};
