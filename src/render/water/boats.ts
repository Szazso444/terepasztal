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
  w: number;
  h: number;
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
uniform float uTime;
uniform vec3 uWind;
uniform float uRain;
uniform float uNight;
uniform float uZoom;
// shade on the bottom, dark at a foot, a pile under water, lace, whole foam, ripples' light
float shade = 0.0, dark = 0.0, pile = 0.0, lace = 0.0, foam = 0.0, light = 0.0;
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
  vec2 v = vec2(q.x * ahead, abs(q.y - 0.5 * go.w * back * back));
  float behind = go.x - v.x;
  // the bow parts the water
  foam = max(foam, near01(0.075, 0.0, hull) * near01(0.1, 0.9, v.x / go.x) * 0.95 * min(1.0, speed) * on);
  if (behind <= 0.0) return;
  float along = near01(more.y, more.y * 0.45, behind) * on * min(1.0, speed);
  if (along <= 0.0) return;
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
void quayside(vec2 d, vec4 at) {
  vec2 q = vec2(dot(d, at.zw), d.y * at.z - d.x * at.w);
  float quay = boatsBox(q, vec2(-0.46, -${n(JETTY.wide)}), vec2(${n(JETTY.quay)}, ${n(JETTY.wide)}));
  vec2 lo = vec2(${n(JETTY.quay)}, -${n(JETTY.deck)}), hi = vec2(${n(JETTY.end)}, ${n(JETTY.deck)});
  float deck = boatsBox(q, lo, hi);
  vec2 s = d - vec2(0.10 + 0.34 * depth, 0.0) + wob;
  float soft = 0.03 + 0.09 * depth;
  float under = boatsBox(vec2(dot(s, at.zw), s.y * at.z - s.x * at.w), lo, hi);
  shade = max(shade, near01(soft, -soft, under) * seen);
  dark = max(dark, max(near01(0.20, 0.0, quay) * 0.55, near01(0.09, -0.02, deck) * 0.55));
  float beat = sin(uTime * 1.1 + q.y * 3.0 + q.x * 2.0);
  lace = max(lace, near01(0.16 + 0.04 * beat, 0.02, quay) * (0.74 + 0.14 * beat));
  if (deck > 0.4) return;
  for (int k = 0; k < ${JETTY.pairs * 2}; k++) {
    vec2 foot = vec2(${n(JETTY.first)} + ${n(JETTY.step)} * float(k / 2), (k % 2 == 0 ? -1.0 : 1.0) * ${n(JETTY.side)});
    vec2 r = q - foot;
    // back to the map's axes, then to the screen's: across and down, in world pixels
    vec2 m = r.x * at.zw + r.y * vec2(-at.w, at.z);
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
void main() {
  vec3 near = texture(uNear, (vTile + 0.5) / uMap.xy).rgb;
  float wet = near01(0.49, 0.51, near.r);
  if (wet <= 0.0) discard;
  depth = near.b;
  at_ = vTile + uMap.zw;
  wob = 0.022 * vec2(sin(at_.y * 9.0 + uTime * 1.3), sin(at_.x * 8.0 - uTime * 1.1));
  seen = 0.56 * near01(0.85, 0.3, depth) + 0.12;
  vec2 d = vTile - vAt.xy;
  if (vMore.w < 0.5) boat(d, vAt, vGo, vMore);
  else if (vMore.w < 1.5) tower(d, vMore);
  else if (vMore.w < 2.5) bird(d, vMore);
  else quayside(d, vAt);
  lay(vec3(0.02, 0.13, 0.19), shade * (1.0 - 0.75 * uNight) * (1.0 - 0.5 * uRain));
  lay(vec3(0.03, 0.12, 0.15), dark);
  lay(vec3(0.13, 0.16, 0.10), pile * 0.72);
  lay(light > 0.0 ? vec3(0.75, 0.94, 0.90) : vec3(0.0, 0.05, 0.10), min(0.4, abs(light) * 0.17));
  if (lace + foam > 0.03) {
  vec4 web = noiseAt(at_ + wob * 0.8, 2.1);
  vec4 grain = noiseAt(at_, 5.3);
  float cells = near01(0.92 - lace, 1.22 - lace, web.b * 0.85 + 0.30 * (grain.r - 0.5) + 0.10);
  float whole = near01(0.22, 0.72, foam * (0.62 + 0.45 * web.b + 0.5 * (grain.a - 0.35)));
  // air beaten into the water makes it pale before it shows as foam
  lay(vec3(0.50, 0.78, 0.78), min(0.42, 0.40 * lace + 0.25 * foam));
  lay(vec3(0.90, 0.96, 0.95), max(cells * min(1.0, lace * 1.35) * 0.85, whole * 0.92));
  }
  finalColor = color * wet;
}`;

export class BoatWater {
  readonly root = new Container({ eventMode: 'none', visible: false });
  private readonly data = new Float32Array(MOST * 4 * STRIDE);
  private readonly buffer: Buffer;
  private readonly uniforms = new UniformGroup({
    uMap: { value: new Float32Array(4), type: 'vec4<f32>' },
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
        this.put(h.x, h.y, h.outX, h.outY, 0.2, 3.2, 1.45, 0, 0, 0, 0, 1, 0, 0, QUAY);
      for (let k = 0; k < frame.afloatCount; k++) {
        const b = frame.afloat[k],
          on = b.alpha * frame.life,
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
            ? Math.max(b.beam + REACH, 0.3 * b.wake + 0.55) + 0.5 * Math.abs(b.bend) * b.wake ** 2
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
