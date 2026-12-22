import { BED_SINK } from './bed';
import type { WaterPart } from './parts';

/**
 * The water over the bottom: pale aqua at the edge, turquoise over the shelf, teal at its rim, and
 * a deep blue off it. The rim is cut into fingers and patches, never a band drawn round the shore.
 * What lies on the bottom loses its red first and then its shape; what stands up from it keeps
 * more. Sunlight plays on the shallows. All still water has these colours, a lake too: it is only
 * shallower (field.ts). Over a river there is only a tint, clear at its sides and deep down its
 * middle, so its painted streaks and banks stay.
 */
export const depth: WaterPart = {
  name: 'depth',
  glsl: `
void depth(inout Water w) {
  if (w.wet <= 0.0) return;
  // one look for both: broad patches of current, and the rim's fingers
  vec4 slow = noiseAt(w.at + uTime * vec2(0.010, -0.006), 64.0);
  float patchy = slow.r - 0.5;
  float d = w.depth;
  if (d < 0.998) {
    float ragged = 0.9 * (slow.g - 0.5) + 0.62 * (0.5 - bottomBroad.r) + 0.10 * (bottomBroad.a - 0.5);
    d = clamp(d + ragged * 0.62 * near01(0.12, 0.62, d) * near01(1.0, 0.90, d), 0.0, 1.0);
  }
  // a river's water runs on out into the still water, over a channel of its own
  d = max(d, 0.42 * near01(0.0, 0.7, w.river));
  vec3 water = mix(vec3(0.50, 0.79, 0.70), vec3(0.17, 0.59, 0.58), near01(0.04, 0.34, d));
  water = mix(water, vec3(0.045, 0.415, 0.475), near01(0.36, 0.74, d));
  water = mix(water, vec3(0.060, 0.215, 0.335), near01(0.68, 0.97, d));
  // the open water is not one sheet: broad stretches darker and bluer, lighter and greener
  water *= 1.0 + patchy * vec3(0.40, 0.60, 0.38) * near01(0.3, 0.9, d);
  vec3 c = water;
  if (d < 0.93) {
    vec3 floor3 = w.color;
    float shallow = near01(0.58, 0.10, d) * near01(0.10, 0.6, w.shore) * (1.0 - uNight) * (1.0 - w.river) * uLife;
    if (shallow > 0.0) {
      // light on the bottom: a web that drifts one way while the waves over it bend it another
      vec2 q = w.at + (bottomBroad.rg - 0.5) * 1.6 + uTime * vec2(0.030, 0.018)
        + (vec2(surfaceSwell.r, surfaceCrest.a) - 0.5) * 0.55;
      float web = noiseAt(q, 5.5).b;
      floor3 += vec3(0.95, 1.0, 0.80) * near01(0.52, 0.98, web) * 0.17 * shallow * (1.0 - 0.7 * uRain);
    }
    // even at the edge there is a hand of water over the sand
    float over = (d + 0.20 * near01(-0.02, 0.10, w.shore)) * (1.0 - 0.68 * bottomRise);
    float cover = mix(1.0 - exp(-over * 2.7), 1.0, near01(0.62, 0.93, d));
    c = mix(floor3 * exp(-over * vec3(3.4, 0.55, 0.75)), water, cover);
  }
  // the clear edge: the painted ground itself, wet, then more and more of the water's own
  float clear = mix(0.62, 1.0, near01(0.02, ${(BED_SINK - 0.2).toFixed(2)}, w.shore));
  // the water stands a little proud of the sand: a dark foot, and light gathered just inside it
  float rim = near01(0.085, 0.0, w.shore), lens = near01(0.05, 0.10, w.shore) * near01(0.21, 0.11, w.shore);
  c = mix(c, vec3(0.33, 0.40, 0.32), rim * 0.60);
  c = mix(c, vec3(0.86, 0.95, 0.84), lens * 0.42 * (1.0 - 0.6 * uNight));
  clear = max(clear, max(rim * 0.62, lens * 0.60));
  // past the map's outline there is no painted ground to show
  clear = max(clear, near01(-0.35, -0.05, w.past));
  // at a mouth the painter leaves no bottom: there the drawing hides its water at once
  clear = mix(clear, 0.92 * near01(0.0, 0.10, w.shore), near01(0.0, 0.3, w.river));
  // a river keeps its painting under a tint, deeper down its middle
  vec3 flow = mix(vec3(0.34, 0.66, 0.60), vec3(0.035, 0.36, 0.44), near01(0.03, 0.36, w.shore));
  w.color = mix(c, flow, near01(0.0, 1.0, w.river));
  w.alpha = w.wet * mix(clear, mix(0.34, 0.54, near01(0.04, 0.34, w.shore)), near01(0.35, 1.0, w.river));
}`,
};
