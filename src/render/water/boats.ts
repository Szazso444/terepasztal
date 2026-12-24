import {
  Buffer,
  BufferUsage,
  Container,
  Geometry,
  GlProgram,
  Mesh,
  Shader,
  UniformGroup,
  type TextureSource,
} from 'pixi.js';
import { NOISE_SIZE } from './noise';
import type { WaterFrame } from './parts';

/**
 * The water about the boats, the birds and the harbours. A boat throws its shade on the bottom,
 * apart from the hull where the water is clear and deep; under way it pushes foam at the bow, opens
 * a V behind it and leaves a churned middle that breaks up into lace. The foam's lace lies on the
 * water, so the boat leaves it behind. Round a jetty's piles foam comes and goes, and each goes on
 * down under the water, broken by the ripples. A bird sits in rings, a lighthouse's rock in surf.
 *
 * It is a mesh of its own over the water's (waterMesh.ts), one piece for each thing that floats or
 * stands there, all in one draw: the open sea pays nothing for it.
 */
/** What the water's own drawing hands on: the field's picture `near`, the shared noise, the map. */
export interface Shallows {
  near: TextureSource;
  noise: TextureSource;
  /** the map's size, and the tiles of sea its field goes on past each edge */
  w: number;
  h: number;
  rim: number;
  originX: number;
  originY: number;
}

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

/** Pieces there can be at a time, and the numbers of a corner: place, tile, `at`, `go`, `more`. */
const MOST = 48,
  STRIDE = 16;
/** What a piece is, in `more.w`. */
const BOAT = 0,
  TOWER = 1,
  BIRD = 2,
  QUAY = 3;
/** Tiles its shade, its foam and its rings reach past a hull; the reach about a tower and a bird. */
const REACH = 0.72,
  TOWER_REACH = 1,
  BIRD_REACH = 0.72;

const VERTEX = `#version 300 es
in vec2 aPosition;
in vec2 aTile;
in vec4 aAt;
in vec4 aGo;
in vec4 aMore;
out vec2 vTile;
flat out vec4 vAt;
flat out vec4 vGo;
flat out vec4 vMore;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  vTile = aTile;
  vAt = aAt;
  vGo = aGo;
  vMore = aMore;
  mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vTile;
// place and way; half its length, half its width, speed, bend; in sight, tiles of wake, phase, kind
flat in vec4 vAt;
flat in vec4 vGo;
flat in vec4 vMore;
out vec4 finalColor;
uniform sampler2D uNear;
uniform sampler2D uNoise;
uniform vec4 uMap;
uniform float uRim;
uniform float uTime;
uniform vec3 uWind;
uniform float uRain;
uniform float uNight;
uniform float uZoom;
// shade on the bottom, dark at a foot, lace, whole foam, ripples' light
// a wake's churned water and its low waves; the shade of a house
float trail = 0.0, swell = 0.0, house = 0.0;
float shade = 0.0, dark = 0.0, lace = 0.0, foam = 0.0, light = 0.0;
float depth, seen;
vec2 at_, wob;
vec4 color = vec4(0.0);
float near01(float from, float to, float v) { return smoothstep(from, to, v); }
void lay(vec3 c, float a) {
  a = clamp(a, 0.0, 1.0);
  color = vec4(c * a, a) + color * (1.0 - a);
}
vec4 noiseAt(vec2 tiles, float size) {
  return textureLod(uNoise, tiles / size, max(0.0, log2(${n(NOISE_SIZE / 32)} / (size * uZoom))));
}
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
void tower(vec2 d, vec4 more) {
  float on = more.x, r = length(d);
  // the lighthouse's rock: a wave climbs it on the weather side, and foam is left all round
  float ang = dot(d / max(r, 0.01), uWind.xy);
  float beat = 0.5 + 0.5 * sin(uTime * 1.15 + ang * 1.6);
  // ragged: tongues of foam reach out between the stones of its foot
  vec4 rag = noiseAt(at_ + uWind.xy * uTime * 0.02, 3.7);
  float edge = (r - 0.29) * (1.0 + 2.6 * (rag.g - 0.35)) + 0.10 * (rag.r - 0.5);
  float wide = 0.10 + (0.10 + 0.22 * uWind.z) * beat * (0.65 - 0.35 * ang);
  lace = max(lace, near01(wide * 1.7, -0.04, edge) * (0.60 + 0.16 * uWind.z) * on);
  dark = max(dark, near01(0.12, 0.0, edge) * 0.4 * on);
  foam = max(foam, near01(wide * 0.55, -0.02, edge) * (0.22 + 0.42 * beat) * (0.75 - 0.35 * ang) * on);
  shade = max(shade, near01(0.34, 0.1, length(d - vec2(0.3, 0.0) + wob)) * seen * on);
}
void bird(vec2 d, vec4 more) {
  float on = more.x, r = length(d);
  for (int k = 0; k < 2; k++) {
    float age = fract(uTime * 0.27 + more.z + float(k) * 0.5);
    float ring = (r - 0.12 - 0.42 * age) / 0.024;
    light += exp(-ring * ring) * (1.0 - age) * on * 0.9;
  }
  shade = max(shade, near01(0.2, 0.05, length(d - vec2(0.12, 0.0) + wob)) * seen * 0.6 * on);
}
void boat(vec2 d, vec4 at, vec4 go, vec4 more) {
  float on = more.x;
  vec2 q = vec2(dot(d, at.zw), d.y * at.z - d.x * at.w);
  float hull = boatsHull(q, go.x, go.y);
  // its shade slides away from it toward the lower right, further where it is deeper
  vec2 s = d - vec2(0.10 + 0.42 * depth, 0.0) + wob;
  float soft = 0.035 + 0.12 * depth;
  shade = max(shade, near01(soft, -soft, boatsHull(vec2(dot(s, at.zw), s.y * at.z - s.x * at.w),
    go.x, go.y * 1.15)) * seen * on);
  dark = max(dark, near01(0.075, 0.0, hull) * 0.42 * on);
  float speed = min(1.5, abs(go.z) * 5.0);
  lace = max(lace, near01(0.10, 0.02, hull) * (0.52 + 0.10 * sin(uTime * 1.2 + more.z) + 0.2 * speed) * on);
  // slow rings from a hull that rocks at its rope
  light += sin((hull - uTime * 0.045) * 62.0) * near01(0.34, 0.06, hull) * step(0.0, hull)
    * max(0.0, 1.0 - speed) * 0.24 * on;
  if (speed <= 0.0) return;
  float ahead = go.z < 0.0 ? -1.0 : 1.0;
  float back = max(-q.x * ahead, 0.0);
  float over = q.y - 0.5 * go.w * back * back;
  vec2 v = vec2(q.x * ahead, abs(over));
  float behind = go.x - v.x;
  float full = min(1.0, speed) * on;
  // the bow parts the water
  foam = max(foam, near01(0.07, 0.0, hull) * near01(0.2, 0.95, v.x / go.x) * 0.85 * full);
  float along = near01(more.y, more.y * 0.35, behind) * full;
  if (behind <= 0.0 || along <= 0.0) return;
  // no two alike
  float own = fract(more.z * 0.731);
  vec4 n = noiseAt(at_, 2.7);
  // what the screw has churned: a broad patch that breaks into lace and widens as it dies
  float aft = -v.x - go.x * 0.75;
  float mid = (v.y + (n.r - 0.5) * 0.10 * near01(0.2, 1.2, aft)) / (go.y * 0.95 + 0.12 * aft);
  float patch_ = near01(1.25, 0.35, mid) * near01(0.0, 0.14, aft);
  trail = max(trail, patch_ * exp(-aft * (0.50 + 0.22 * own)) * 1.04 * along);
  foam = max(foam, patch_ * exp(-aft * 4.2) * 0.62 * along);
  // two thin low waves that open from the bow; the sea wears the one to windward down
  float spread = 0.27 + 0.07 * own;
  float arm = (v.y - go.y * 0.4 - spread * behind + (n.g - 0.5) * 0.14 * near01(0.5, 1.6, behind)) / (0.022 + 0.034 * behind);
  float lee = dot(vec2(-at.w, at.z) * sign(over), uWind.xy);
  float worn = clamp(0.70 + 0.30 * lee * uWind.z + 2.4 * (n.g - 0.5), 0.0, 1.0);
  float rise = near01(go.x * 0.9, go.x * 2.1, behind) * exp(-behind * 0.75) * worn * along;
  swell = max(swell, exp(-arm * arm) * rise * (0.35 + 0.95 * near01(0.35, 0.65, n.r)));
  // its own dark back side
  dark = max(dark, exp(-(arm + 1.5) * (arm + 1.5)) * rise * 0.30);
  light += sin(behind * 19.0 + v.y * v.y * 12.0) * near01(0.2, -1.4, arm) * exp(-behind * 0.8) * 0.22 * along;
}
// how dark a block from lo to hi (out, to the side) makes what its shade falls on, thrown toward
// +x: its walls wall tiles, and from there to tip narrower by taper up to its ridge or point
float boatsCast(vec2 d, vec2 way, vec2 lo, vec2 hi, float wall, float tip, float taper, float soft) {
  vec2 a = way * lo.x + vec2(-way.y, way.x) * lo.y, b = way * hi.x + vec2(-way.y, way.x) * hi.y;
  vec2 low = min(a, b), high = max(a, b);
  float thrown = clamp(d.x - high.x, 0.0, tip);
  float in_ = taper * max(0.0, thrown - wall) / max(0.01, tip - wall) * 0.5 * (high.y - low.y);
  return near01(soft, -soft, boatsBox(vec2(d.x - thrown, d.y), low + vec2(0.0, in_), high - vec2(0.0, in_)));
}
// the house in the water before its quay: straight down from the water's line, in a few broad masses
void quayMirror(vec2 d, vec2 way) {
  vec2 side = vec2(-way.y, way.x);
  vec2 a = way * -0.46 - side * ${n(JETTY.wide)}, b = way * ${n(JETTY.quay)} + side * ${n(JETTY.wide)};
  vec2 low = min(a, b), high = max(a, b);
  // world pixels across and down from the middle of the house, and the quay's foot under it there
  vec2 s = vec2((d.x - d.y) * 32.0, (d.x + d.y) * 16.0);
  if (s.x < (low.x - high.y) * 32.0 || s.x > (high.x - low.y) * 32.0) return;
  float foot = s.x > (high.x - high.y) * 32.0 ? 32.0 * high.x - 0.5 * s.x : 32.0 * high.y + 0.5 * s.x;
  float down = s.y - foot;
  if (down < -1.5 || down > 36.0) return;
  vec4 n = noiseAt(vec2(s.x * 0.012 + uTime * 0.02, down * 0.075 - uTime * 0.05), 1.6);
  float x = s.x + sin(down * 0.75 - uTime * 1.5) * (0.3 + 0.06 * down) + (n.g - 0.5) * 0.35 * down;
  // its edges are torn level by the ripples, more so further from the wall
  float torn = noiseAt(vec2(s.x * 0.006 - uTime * 0.012, s.y * 0.085 - uTime * 0.03), 1.3).r - 0.5;
  float y = down + torn * (3.0 + 0.95 * max(0.0, down - 6.0)) * 1.6;
  // gaps lie level, wider ones further down
  float keep = near01(-0.10, 0.10, n.r - 0.28 - 0.0075 * max(0.0, down - 8.0));
  vec2 hall = way * 0.04 - side * 0.22, tower_ = way * 0.04 + side * 0.58;
  float inHall = near01(28.0, 25.0, abs(x - (hall.x - hall.y) * 32.0));
  float inTower = near01(13.0, 11.0, abs(x - (tower_.x - tower_.y) * 32.0));
  vec3 mass = mix(vec3(0.50, 0.32, 0.24), vec3(0.17, 0.35, 0.47), near01(16.5, 19.5, y));
  mass = mix(mass, mix(vec3(0.77, 0.75, 0.62), vec3(0.18, 0.28, 0.44), near01(21.0, 24.0, y)), inTower);
  float is = max(inHall * near01(29.0, 24.0, y), inTower * near01(34.0, 29.0, y));
  lay(mass, is * keep * near01(6.0, 9.0, down) * exp(-max(0.0, down - 9.0) * 0.055) * 0.70);
  // the wall itself goes on below: two courses of blocks, seen through the water
  float wall = near01(-1.0, 0.0, down) * near01(12.6, 9.0, down);
  float bx = s.x + sin(down * 0.6 + uTime * 1.2) * 0.35;
  float course = step(6.6, down);
  float joint = max(near01(0.75, 0.2, abs(down - 6.6)), near01(0.7, 0.2, abs(fract(bx / 11.0 + 0.5 * course) - 0.5) * 11.0));
  vec3 stone = mix(vec3(0.62, 0.58, 0.40), vec3(0.24, 0.50, 0.48), near01(2.0, 12.0, down));
  lay(stone * (1.0 - 0.45 * joint), wall * mix(0.92, 0.40, near01(3.0, 12.0, down)));
  lay(vec3(0.085, 0.165, 0.095), near01(-1.5, -0.5, down) * near01(4.4, 3.0, down + (n.r - 0.5) * 2.0) * 0.90);
}
void quayside(vec2 d, vec4 at, float wet) {
  vec2 way = at.zw, side = vec2(-way.y, way.x);
  vec2 q = vec2(dot(d, way), dot(d, side));
  float quay = boatsBox(q, vec2(-0.46, -${n(JETTY.wide)}), vec2(${n(JETTY.quay)}, ${n(JETTY.wide)}));
  vec2 lo = vec2(${n(JETTY.quay)}, -${n(JETTY.deck)}), hi = vec2(${n(JETTY.end)}, ${n(JETTY.deck)});
  // one shade of all that stands here, thrown as a boat's is: hall, chimney, tower, deck and piles
  float sink = 0.42 * depth * wet, soft = 0.028 + 0.11 * depth * wet;
  vec2 e = d + wob * wet;
  float gable = abs(way.y);
  house = max(boatsCast(e, way, vec2(-0.26, -0.82), vec2(0.34, 0.38), 0.42 + sink, 0.66 + sink, gable, soft),
    max(boatsCast(e, way, vec2(0.10, -0.71), vec2(0.22, -0.59), 0.78 + sink, 0.80 + sink, 0.0, soft),
    boatsCast(e, way, vec2(-0.16, 0.38), vec2(0.24, 0.78), 0.74 + sink, 1.06 + sink, 0.94, soft)));
  vec2 g = e - vec2(0.07 + sink, 0.0);
  vec2 gq = vec2(dot(g, way), dot(g, side));
  float sheds = max(house, near01(soft, -soft, min(boatsBox(gq, lo, hi),
    boatsBox(gq, vec2(-0.46, -${n(JETTY.wide)}), vec2(${n(JETTY.quay)}, ${n(JETTY.wide)})))));
  for (int k = 0; k < ${JETTY.pairs * 2}; k++) {
    vec2 foot = vec2(${n(JETTY.first)} + ${n(JETTY.step)} * float(k / 2), (k % 2 == 0 ? -1.0 : 1.0) * ${n(JETTY.side)});
    vec2 r = e - way * foot.x - side * foot.y;
    r.x -= clamp(r.x, 0.0, (k / 2) % 2 == 0 ? 0.20 + sink : 0.13 + sink);
    sheds = max(sheds, near01(0.030 + 0.6 * soft, 0.030 - 0.5 * soft, length(r)));
  }
  shade = max(shade, sheds * seen);
  dark = max(dark, near01(0.16, 0.0, quay) * 0.40);
  // under the deck it is dark along its whole length
  vec2 b = d - 0.05, c = d - 0.14;
  float band = min(boatsBox(vec2(dot(b, way), dot(b, side)), lo, hi), boatsBox(vec2(dot(c, way), dot(c, side)), lo, hi));
  dark = max(dark, near01(0.07, -0.02, band) * 0.66);
  float beat = sin(uTime * 1.1 + q.y * 3.0 + q.x * 2.0);
  lace = max(lace, near01(0.13 + 0.03 * beat, 0.02, quay) * (0.50 + 0.12 * beat));
}
void quayPiles(vec2 d, vec4 at) {
  vec2 way = at.zw, side = vec2(-way.y, way.x);
  float blow = near01(0.05, 0.6, uWind.z);
  vec4 n = noiseAt(at_ - uWind.xy * uTime * 0.05, 1.7);
  float white = 0.0;
  for (int k = 0; k < ${JETTY.pairs * 2}; k++) {
    vec2 foot = vec2(${n(JETTY.first)} + ${n(JETTY.step)} * float(k / 2), (k % 2 == 0 ? -1.0 : 1.0) * ${n(JETTY.side)});
    vec2 r = d - way * foot.x - side * foot.y;
    // seen down through the water: the wood goes green, then blue, then is gone
    float down = (r.x + r.y) * 16.0;
    float across = (r.x - r.y) * 32.0 + sin(down * 0.7 - uTime * 1.6 + float(k)) * (0.12 + 0.035 * max(down, 0.0));
    float in_ = near01(1.75, 1.05, abs(across)) * near01(-0.5, 0.5, down);
    lay(mix(vec3(0.17, 0.17, 0.09), vec3(0.12, 0.42, 0.47), near01(1.5, 9.0, down)), in_ * near01(14.0, 3.0, down) * 0.85);
    // foam where the sea comes from, a little lace adrift in the lee
    float own = fract(sin(float(k) * 12.9 + 1.7) * 43.7);
    float swash = 0.5 + 0.5 * sin(uTime * (1.0 + 0.4 * own) + own * 6.3);
    float away = length(r);
    float face = 0.5 - 0.5 * dot(r / max(away, 0.01), uWind.xy);
    float much = (0.25 + 0.75 * blow) * (0.45 + 0.75 * own);
    white = max(white, near01(0.055 + (0.03 + 0.05 * swash) * much, 0.035, away + (n.r - 0.5) * 0.05)
      * near01(0.25, 0.8, face) * (0.45 + 0.5 * swash) * much);
    vec2 lag = r - uWind.xy * 0.13;
    lace = max(lace, near01(0.24, 0.05, length(lag)) * 0.60 * much * (0.7 + 0.3 * swash));
  }
  lay(vec3(0.89, 0.96, 0.94), white * 0.9);
}
void main() {
  vec3 near = texture(uNear, (vTile + 0.5 + uRim) / (uMap.xy + 2.0 * uRim)).rgb;
  float wet = near01(0.49, 0.51, near.r);
  if (wet <= 0.0 && vMore.w < 2.5) discard;
  depth = near.b;
  at_ = vTile + uMap.zw;
  wob = 0.022 * vec2(sin(at_.y * 9.0 + uTime * 1.3), sin(at_.x * 8.0 - uTime * 1.1));
  seen = 0.56 * near01(0.85, 0.3, depth) + 0.12;
  vec2 d = vTile - vAt.xy;
  if (vMore.w < 0.5) boat(d, vAt, vGo, vMore);
  else if (vMore.w < 1.5) tower(d, vMore);
  else if (vMore.w < 2.5) bird(d, vMore);
  else quayside(d, vAt, wet);
  bool jetty = vMore.w > 2.5;
  lay(vec3(0.02, 0.13, 0.19), shade * (1.0 - 0.75 * uNight) * (1.0 - 0.5 * uRain));
  lay(vec3(0.03, 0.12, 0.15), dark);
  if (jetty && vMore.x > 0.5) {
    quayMirror(d, vAt.zw);
    quayPiles(d, vAt);
  } else if (jetty) lace = 0.0;
  lay(light > 0.0 ? vec3(0.75, 0.94, 0.90) : vec3(0.0, 0.05, 0.10), min(0.4, abs(light) * 0.17));
  if (lace + foam + trail + swell > 0.02) {
    vec4 web = noiseAt(at_ + wob * 0.8, 2.1);
    vec4 grain = noiseAt(at_, 5.3);
    float net = web.b * 0.85 + 0.30 * (grain.r - 0.5) + 0.10;
    float cells = near01(0.92 - lace, 1.22 - lace, net) * min(1.0, lace * 1.35) * 0.80;
    float whole = near01(0.22, 0.80, foam * (0.80 + 0.22 * web.b + 0.5 * (grain.a - 0.35))) * 0.90;
    // a wake is first of all water beaten pale, then lace that opens on it
    float fine = noiseAt(at_ + 5.1 - wob, 1.25).b * 0.55 + web.b * 0.40 + 0.55 * (grain.r - 0.5) + 0.10;
    lay(mix(vec3(0.45, 0.74, 0.74), vec3(0.24, 0.53, 0.62), depth), 0.72 * trail * (0.7 + 0.6 * grain.r));
    lay(mix(vec3(0.82, 0.93, 0.92), vec3(0.64, 0.81, 0.85), depth), near01(0.96 - trail, 1.46 - trail, fine) * 0.74);
    lay(mix(vec3(0.70, 0.89, 0.88), vec3(0.42, 0.64, 0.72), depth), swell * (0.45 + 0.4 * grain.r));
    lay(vec3(0.50, 0.78, 0.78), min(0.42, 0.40 * lace + 0.25 * foam));
    lay(mix(vec3(0.90, 0.96, 0.95), vec3(0.82, 0.91, 0.93), depth), max(cells, whole));
  }
  // the shade of a house goes on over the sand beside it
  float dry = house * 0.36 * (1.0 - wet) * (1.0 - 0.6 * uNight);
  finalColor = color * wet + vec4(vec3(0.17, 0.18, 0.20) * dry, dry);
}`;

export class BoatWater {
  readonly root = new Container({ eventMode: 'none', visible: false });
  private readonly data = new Float32Array(MOST * 4 * STRIDE);
  private readonly buffer: Buffer;
  private readonly uniforms = new UniformGroup({
    uMap: { value: new Float32Array(4), type: 'vec4<f32>' },
    uRim: { value: 0, type: 'f32' },
    uTime: { value: 0, type: 'f32' },
    uWind: { value: new Float32Array(3), type: 'vec3<f32>' },
    uRain: { value: 0, type: 'f32' },
    uNight: { value: 0, type: 'f32' },
    uZoom: { value: 1, type: 'f32' },
  });
  private readonly mesh: Mesh<Geometry, Shader>;
  private near: TextureSource;
  private used = 0;

  constructor(
    shallows: Shallows,
    private readonly surface: (x: number, y: number) => { x: number; y: number },
  ) {
    const index = new Uint32Array(MOST * 6);
    for (let k = 0; k < MOST; k++)
      index.set(
        [0, 1, 2, 0, 2, 3].map((c) => k * 4 + c),
        k * 6,
      );
    this.buffer = new Buffer({
      data: this.data,
      usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
    });
    const lie = (offset: number, format: 'float32x2' | 'float32x4') => ({
      buffer: this.buffer,
      format,
      stride: STRIDE * 4,
      offset: offset * 4,
    });
    this.near = shallows.near;
    this.mesh = new Mesh({
      geometry: new Geometry({
        attributes: {
          aPosition: lie(0, 'float32x2'),
          aTile: lie(2, 'float32x2'),
          aAt: lie(4, 'float32x4'),
          aGo: lie(8, 'float32x4'),
          aMore: lie(12, 'float32x4'),
        },
        indexBuffer: index,
      }),
      shader: new Shader({
        glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'water-boats' }),
        resources: { uNear: shallows.near, uNoise: shallows.noise, boats: this.uniforms },
      }),
    });
    this.root.addChild(this.mesh);
    this.root.on('destroyed', () => this.mesh.shader?.destroy());
  }

  /** One frame, after the water's own (`WaterMesh.update`), whose pictures it reads. */
  update(frame: WaterFrame, shallows: Shallows) {
    if (shallows.near !== this.near) this.mesh.shader!.resources.uNear = this.near = shallows.near;
    this.used = 0;
    if (frame.life > 0) {
      for (const h of frame.harbours)
        // in the ice only its shade is left: nothing is mirrored, and no foam goes round the piles
        this.put(h.x, h.y, h.outX, h.outY, -0.6, 3.4, 2.1, 0, 0, 0, 0, h.iced ? 0 : 1, 0, 0, QUAY);
      for (let k = 0; k < frame.afloatCount; k++) {
        const b = frame.afloat[k],
          on = b.alpha * frame.life * (1 - (b.ice ?? 0)),
          c = Math.cos(b.angle),
          s = Math.sin(b.angle);
        if (b.half === 0) {
          const tower = b.lamp > 0,
            r = tower ? TOWER_REACH : BIRD_REACH;
          this.put(b.x, b.y, c, s, -r, r, r, 0, 0, 0, 0, on, 0, b.phase, tower ? TOWER : BIRD);
          continue;
        }
        const end = b.half + REACH,
          trail = b.speed ? Math.max(end, b.half + b.wake + 0.1) : end,
          side = b.speed
            ? Math.max(b.beam + REACH, 0.36 * (b.wake + 0.3) + 0.35) +
              0.5 * Math.abs(b.bend) * b.wake ** 2
            : b.beam + REACH;
        this.put(
          b.x,
          b.y,
          c,
          s,
          b.speed < 0 ? -end : -trail,
          b.speed < 0 ? trail : end,
          side,
          b.half,
          b.beam,
          b.speed,
          b.bend,
          on,
          b.wake,
          b.phase,
          BOAT,
        );
      }
    }
    this.root.visible = this.used > 0;
    if (!this.used) return;
    this.data.fill(0, this.used * 4 * STRIDE);
    this.buffer.update();
    const u = this.uniforms.uniforms,
      map = u.uMap as Float32Array,
      wind = u.uWind as Float32Array;
    map[0] = shallows.w;
    map[1] = shallows.h;
    map[2] = shallows.originX;
    map[3] = shallows.originY;
    wind[0] = frame.wind.tile.x;
    wind[1] = frame.wind.tile.y;
    wind[2] = frame.wind.strength;
    u.uRim = shallows.rim;
    u.uTime = frame.clock;
    u.uRain = frame.rain;
    u.uNight = frame.night;
    u.uZoom = frame.zoom;
  }

  /** A piece about (x, y) that heads along (c, s), from `back` to `front` tiles and `side` wide. */
  private put(
    x: number,
    y: number,
    c: number,
    s: number,
    back: number,
    front: number,
    side: number,
    half: number,
    beam: number,
    speed: number,
    bend: number,
    on: number,
    wake: number,
    phase: number,
    kind: number,
  ) {
    if (this.used >= MOST) return;
    const p = this.surface(x, y),
      d = this.data;
    let o = this.used++ * 4 * STRIDE;
    for (let k = 0; k < 4; k++) {
      const along = k === 1 || k === 2 ? front : back,
        across = k > 1 ? side : -side,
        dx = c * along - s * across,
        dy = s * along + c * across;
      d[o++] = p.x + (dx - dy) * 32;
      d[o++] = p.y + (dx + dy) * 16;
      d[o++] = x + dx;
      d[o++] = y + dy;
      d[o++] = x;
      d[o++] = y;
      d[o++] = c;
      d[o++] = s;
      d[o++] = half;
      d[o++] = beam;
      d[o++] = speed;
      d[o++] = bend;
      d[o++] = on;
      d[o++] = wake;
      d[o++] = phase;
      d[o++] = kind;
    }
  }
}
