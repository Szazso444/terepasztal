import type { WaterPart } from './parts';
import { HARBOURS, harboursInto } from './shelter';

/**
 * The water about the boats, the birds and the harbours. A boat throws its shade on the bottom,
 * apart from the hull where the water is clear and deep; under way it pushes foam at the bow, opens
 * a V behind it and leaves a churned middle that breaks up into lace. The foam's lace lies on the
 * water, so the boat leaves it behind. Round a jetty's piles foam comes and goes, and each goes on
 * down under the water, broken by the ripples. A bird sits in rings, a lighthouse's rock in surf.
 */
/** Boats and birds the shader can take at a time. */
const BOATS_MAX = 16;
/** The jetty as tools/asset-pipeline/harbour/render.py builds it: its piles, its deck, the quay. */
export const JETTY = {
  /** tiles out to the first pair of piles, between the pairs, and to either side of the middle */
  first: 0.92,
  step: 0.38,
  pairs: 5,
  side: 0.182,
  /** half the deck's width, the quay's edge, the deck's end and half the quay's length */
  deck: 0.17,
  quay: 0.78,
  end: 2.44,
  wide: 0.985,
} as const;

const n = (v: number) => v.toFixed(4);

export const boats: WaterPart = {
  name: 'boats',
  uniforms: () => ({
    uBoatsCount: { value: 0, type: 'i32' },
    // place and way
    uBoatsAt: { value: new Float32Array(4 * BOATS_MAX), type: 'vec4<f32>', size: BOATS_MAX },
    // half its length, half its width, speed, bend
    uBoatsGo: { value: new Float32Array(4 * BOATS_MAX), type: 'vec4<f32>', size: BOATS_MAX },
    // in sight, tiles of wake, a phase of its own, 1 for a lighthouse
    uBoatsMore: { value: new Float32Array(4 * BOATS_MAX), type: 'vec4<f32>', size: BOATS_MAX },
    uBoatsQuays: { value: 0, type: 'i32' },
    uBoatsQuay: { value: new Float32Array(4 * HARBOURS), type: 'vec4<f32>', size: HARBOURS },
  }),
  update(frame, u) {
    const at = u.uBoatsAt as Float32Array,
      go = u.uBoatsGo as Float32Array,
      more = u.uBoatsMore as Float32Array,
      count = Math.min(BOATS_MAX, frame.afloatCount);
    for (let k = 0; k < count; k++) {
      const b = frame.afloat[k],
        i = k * 4;
      at[i] = b.x;
      at[i + 1] = b.y;
      at[i + 2] = Math.cos(b.angle);
      at[i + 3] = Math.sin(b.angle);
      go[i] = b.half;
      go[i + 1] = b.beam;
      go[i + 2] = b.speed;
      go[i + 3] = b.bend;
      more[i] = b.alpha * frame.life;
      more[i + 1] = b.wake;
      more[i + 2] = b.phase;
      more[i + 3] = b.half === 0 && b.lamp > 0 ? 1 : 0;
    }
    u.uBoatsCount = frame.life > 0 ? count : 0;
    u.uBoatsQuays = frame.life > 0 ? harboursInto(u.uBoatsQuay as Float32Array, frame) : 0;
  },
  glsl: `
// tiles from a hull seen from above, its bow toward +x; below 0 inside
float boatsHull(vec2 q, float len, float beam) {
  float u = clamp(q.x / len, -1.0, 1.0);
  float half_ = beam * (u > 0.0 ? 1.0 - u * u : 1.0 - 0.3 * u * u * u * u);
  vec2 o = vec2(abs(q.x) - len, abs(q.y) - half_);
  return length(max(o, 0.0)) + min(max(o.x, o.y), 0.0);
}
float boatsBox(vec2 q, vec2 lo, vec2 hi) {
  vec2 o = max(lo - q, q - hi);
  return length(max(o, 0.0)) + min(max(o.x, o.y), 0.0);
}
void boats(inout Water w) {
  if (w.wet <= 0.0 || uBoatsCount + uBoatsQuays == 0) return;
  // shade on the bottom, dark at a foot, a pile under water, lace, whole foam, ripples' light
  float shade = 0.0, dark = 0.0, pile = 0.0, lace = 0.0, foam = 0.0, light = 0.0;
  vec2 wob = 0.022 * vec2(sin(w.at.y * 9.0 + uTime * 1.3), sin(w.at.x * 8.0 - uTime * 1.1));
  float seen = 0.56 * near01(0.85, 0.3, w.depth) + 0.12;
  for (int i = 0; i < uBoatsCount; i++) {
    vec4 at = uBoatsAt[i], go = uBoatsGo[i], more = uBoatsMore[i];
    vec2 d = w.p - at.xy;
    if (dot(d, d) > (more.y + 1.4) * (more.y + 1.4)) continue;
    float on = more.x;
    if (go.x == 0.0) {
      float r = length(d);
      if (more.w > 0.5) {
        // the lighthouse's rock: a wave climbs it on the weather side, and foam is left all round
        float ang = dot(d / max(r, 0.01), uWind.xy);
        float beat = 0.5 + 0.5 * sin(uTime * 1.15 + ang * 1.6);
        // ragged: tongues of foam reach out between the stones of its foot
        vec4 rag = noiseAt(w.at + uWind.xy * uTime * 0.02, 3.7);
        float edge = (r - 0.29) * (1.0 + 2.6 * (rag.g - 0.35)) + 0.10 * (rag.r - 0.5);
        float wide = 0.10 + (0.10 + 0.22 * uWind.z) * beat * (0.65 - 0.35 * ang);
        lace = max(lace, near01(wide * 1.7, -0.04, edge) * (0.60 + 0.16 * uWind.z) * on);
        dark = max(dark, near01(0.12, 0.0, edge) * 0.4 * on);
        foam = max(foam, near01(wide * 0.55, -0.02, edge) * (0.22 + 0.42 * beat) * (0.75 - 0.35 * ang) * on);
        shade = max(shade, near01(0.34, 0.1, length(d - vec2(0.3, 0.0) + wob)) * seen * on);
      } else {
        for (int k = 0; k < 2; k++) {
          float age = fract(uTime * 0.27 + more.z + float(k) * 0.5);
          float ring = (r - 0.12 - 0.42 * age) / 0.024;
          light += exp(-ring * ring) * (1.0 - age) * on * 0.9;
        }
        shade = max(shade, near01(0.2, 0.05, length(d - vec2(0.12, 0.0) + wob)) * seen * 0.6 * on);
      }
      continue;
    }
    vec2 q = vec2(dot(d, at.zw), d.y * at.z - d.x * at.w);
    float hull = boatsHull(q, go.x, go.y);
    // its shade slides away from it toward the lower right, further where it is deeper
    vec2 s = d - vec2(0.10 + 0.42 * w.depth, 0.0) + wob;
    float soft = 0.035 + 0.12 * w.depth;
    shade = max(shade, near01(soft, -soft, boatsHull(vec2(dot(s, at.zw), s.y * at.z - s.x * at.w),
      go.x, go.y * 1.15)) * seen * on);
    dark = max(dark, near01(0.075, 0.0, hull) * 0.42 * on);
    float speed = min(1.5, abs(go.z) * 5.0);
    lace = max(lace, near01(0.10, 0.02, hull) * (0.52 + 0.10 * sin(uTime * 1.2 + more.z) + 0.2 * speed) * on);
    // slow rings from a hull that rocks at its rope
    light += sin((hull - uTime * 0.045) * 62.0) * near01(0.34, 0.06, hull) * step(0.0, hull)
      * max(0.0, 1.0 - speed) * 0.24 * on;
    if (speed <= 0.0) continue;
    float ahead = go.z < 0.0 ? -1.0 : 1.0;
    float back = max(-q.x * ahead, 0.0);
    vec2 v = vec2(q.x * ahead, abs(q.y - 0.5 * go.w * back * back));
    float behind = go.x - v.x;
    // the bow parts the water
    foam = max(foam, near01(0.075, 0.0, hull) * near01(0.1, 0.9, v.x / go.x) * 0.95 * min(1.0, speed) * on);
    if (behind <= 0.0) continue;
    float along = near01(more.y, more.y * 0.45, behind) * on * min(1.0, speed);
    if (along <= 0.0) continue;
    // the two arms, laid of short crests that stand still beside the boat
    float arm = (v.y - 0.035 - 0.30 * behind) / (0.030 + 0.050 * behind);
    float crest = 0.5 + 0.5 * sin((behind * 0.75 + v.y * 1.5) * 25.0);
    float strong = exp(-behind * 0.62);
    lace = max(lace, exp(-arm * arm * 0.7) * (0.62 + 0.42 * crest) * strong * 1.12 * along);
    foam = max(foam, exp(-arm * arm * 2.2) * (0.4 + 0.6 * crest) * exp(-behind * 1.3) * 0.85 * along);
    // smooth low waves lie across between them
    light += sin(behind * 21.0 + v.y * v.y * 12.0) * near01(0.4, -1.2, arm) * strong * 0.42 * along;
    // the churned water behind the stern
    float aft = -v.x - go.x * 0.8;
    float mid = v.y / (0.055 + 0.045 * aft);
    lace = max(lace, exp(-mid * mid) * near01(0.0, 0.12, aft) * exp(-aft * 0.6) * 1.15 * along);
    foam = max(foam, exp(-mid * mid * 1.6) * near01(0.0, 0.10, aft) * exp(-aft * 3.4) * 0.8 * along);
  }
  for (int i = 0; i < uBoatsQuays; i++) {
    vec4 h = uBoatsQuay[i];
    vec2 d = w.p - h.xy;
    vec2 q = vec2(dot(d, h.zw), d.y * h.z - d.x * h.w);
    if (q.x < 0.2 || q.x > 3.3 || abs(q.y) > 1.9) continue;
    float quay = boatsBox(q, vec2(-0.46, -${n(JETTY.wide)}), vec2(${n(JETTY.quay)}, ${n(JETTY.wide)}));
    vec2 lo = vec2(${n(JETTY.quay)}, -${n(JETTY.deck)}), hi = vec2(${n(JETTY.end)}, ${n(JETTY.deck)});
    float deck = boatsBox(q, lo, hi);
    vec2 s = d - vec2(0.10 + 0.34 * w.depth, 0.0) + wob;
    float soft = 0.03 + 0.09 * w.depth;
    float under = boatsBox(vec2(dot(s, h.zw), s.y * h.z - s.x * h.w), lo, hi);
    shade = max(shade, near01(soft, -soft, under) * seen);
    dark = max(dark, max(near01(0.20, 0.0, quay) * 0.55, near01(0.09, -0.02, deck) * 0.55));
    float beat = sin(uTime * 1.1 + q.y * 3.0 + q.x * 2.0);
    lace = max(lace, near01(0.16 + 0.04 * beat, 0.02, quay) * (0.74 + 0.14 * beat));
    if (deck > 0.4) continue;
    for (int k = 0; k < ${JETTY.pairs * 2}; k++) {
      vec2 foot = vec2(${n(JETTY.first)} + ${n(JETTY.step)} * float(k / 2), (k % 2 == 0 ? -1.0 : 1.0) * ${n(JETTY.side)});
      vec2 r = q - foot;
      // back to the map's axes, then to the screen's: across and down, in world pixels
      vec2 m = r.x * h.zw + r.y * vec2(-h.w, h.z);
      float down = (m.x + m.y) * 16.0;
      float across = (m.x - m.y) * 32.0 + sin(down * 0.85 - uTime * 2.1 + float(k)) * (0.25 + 0.11 * max(down, 0.0));
      pile = max(pile, near01(1.9, 1.0, abs(across)) * near01(-0.5, 0.8, down) * near01(13.0, 4.0, down)
        * (0.72 + 0.28 * sin(down * 2.2 - uTime * 1.7 + float(k) * 1.3)));
      float swash = 0.5 + 0.5 * sin(uTime * 1.25 + float(k) * 1.9);
      float away = length(r);
      foam = max(foam, near01(0.074 + 0.026 * swash, 0.036, away) * (0.58 + 0.32 * swash));
      lace = max(lace, near01(0.20, 0.05, away) * (0.55 + 0.2 * swash));
    }
  }
  lay(w, vec3(0.02, 0.13, 0.19), shade * (1.0 - 0.75 * uNight) * (1.0 - 0.5 * uRain));
  lay(w, vec3(0.03, 0.12, 0.15), dark);
  lay(w, vec3(0.13, 0.16, 0.10), pile * 0.72);
  w.color += light * vec3(0.10, 0.125, 0.12);
  if (lace + foam <= 0.03) return;
  vec4 web = noiseAt(w.at + wob * 0.8, 2.1);
  vec4 grain = noiseAt(w.at, 5.3);
  float cells = near01(0.92 - lace, 1.22 - lace, web.b * 0.85 + 0.30 * (grain.r - 0.5) + 0.10);
  float whole = near01(0.22, 0.72, foam * (0.62 + 0.45 * web.b + 0.5 * (grain.a - 0.35)));
  // air beaten into the water makes it pale before it shows as foam
  lay(w, vec3(0.50, 0.78, 0.78), min(0.42, 0.40 * lace + 0.25 * foam));
  lay(w, vec3(0.90, 0.96, 0.95), max(cells * min(1.0, lace * 1.35) * 0.85, whole * 0.92));
}`,
};
