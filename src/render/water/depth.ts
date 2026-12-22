import { BED_SINK } from './bed';
import type { WaterPart } from './parts';

/**
 * The water over the bottom: pale aqua at the edge, turquoise, teal, and a deep blue off the shelf,
 * each a wide band whose edge the field makes irregular. The bottom shows less and less down to
 * about 0.6 of the depth. Sunlight plays on it in the shallows. A lake is greener and darker than
 * the sea; over a river there is only a tint, so its painted streaks and banks stay.
 */
export const depth: WaterPart = {
  name: 'depth',
  glsl: `
vec3 depthRamp(float d, vec3 a, vec3 b, vec3 c, vec3 e) {
  vec3 k = mix(a, b, near01(0.02, 0.30, d));
  k = mix(k, c, near01(0.24, 0.64, d));
  return mix(k, e, near01(0.58, 1.0, d));
}
void depth(inout Water w) {
  if (w.wet <= 0.0) return;
  vec4 slow = noiseAt(w.at + uTime * 0.012, 23.0);
  vec4 patchy = noiseAt(w.at, 41.0);
  float d = clamp(w.depth + (slow.g - 0.5) * 0.16 * near01(0.05, 0.4, w.depth), 0.0, 1.0);
  // a river's water runs on out into the still water, over a channel of its own
  d = max(d, 0.42 * near01(0.0, 0.7, w.river));
  vec3 sea = depthRamp(d, vec3(0.47, 0.76, 0.68), vec3(0.24, 0.63, 0.63), vec3(0.09, 0.42, 0.50),
    vec3(0.055, 0.225, 0.335));
  vec3 lake = depthRamp(d, vec3(0.42, 0.60, 0.48), vec3(0.24, 0.51, 0.47), vec3(0.12, 0.37, 0.42),
    vec3(0.075, 0.255, 0.335));
  vec3 water = mix(sea, lake, w.lake);
  // the open water is not one sheet: broad darker and lighter stretches
  water *= 1.0 + (patchy.r - 0.5) * 0.30 * near01(0.35, 0.9, d);
  // light on the bottom: two webs that drift through each other
  float shallow = near01(0.62, 0.12, d) * near01(0.12, 0.6, w.shore) * (1.0 - uNight) * (1.0 - w.river);
  if (shallow > 0.0) {
    vec2 q = w.at + (slow.rg - 0.5) * 0.9;
    float web = noiseAt(q + uTime * vec2(0.035, 0.021), 6.5).b
      * noiseAt(q * 1.13 - uTime * vec2(0.027, 0.039), 6.5).b;
    w.color += vec3(0.95, 1.0, 0.85) * near01(0.34, 0.85, web) * 0.15 * shallow * (1.0 - 0.7 * uRain);
  }
  float cover = 1.0 - exp(-d * 4.2);
  vec3 through = w.color * mix(vec3(1.0), vec3(0.50, 0.86, 0.86), near01(0.0, 0.35, d));
  vec3 c = mix(through, water, clamp(0.30 + 0.70 * cover, 0.0, 1.0));
  // the clear edge: the painted ground itself, wet, then more and more of the water's own
  float clear = mix(0.46, 1.0, near01(0.0, ${(BED_SINK - 0.08).toFixed(2)}, w.shore));
  c = mix(c * vec3(0.80, 0.93, 0.90), c, near01(0.0, 0.22, w.shore));
  // at a mouth the painter leaves no bottom: there the drawing hides its water at once
  clear = mix(clear, 0.92 * near01(0.0, 0.10, w.shore), near01(0.0, 0.3, w.river));
  // a river keeps its painting under a tint, deeper down its middle
  vec3 flow = mix(vec3(0.20, 0.54, 0.60), vec3(0.06, 0.34, 0.46), near01(0.05, 0.36, w.shore));
  w.color = mix(c, flow, near01(0.0, 1.0, w.river));
  w.alpha = w.wet * mix(clear, 0.42 * near01(0.0, 0.2, w.shore), near01(0.35, 1.0, w.river));
}`,
};
