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
import type { BelowPiece, WaterFrame } from './parts';
import { declared, waterHead } from './shader';
import { REACH, ROCKS_RES, type RockMap } from './shoreFoamMap';
import { BURST, LENGTH, surge } from './surge';

/**
 * The place where water meets stone, drawn over the water's own mesh (waterMesh.ts) in two more:
 *
 * below  the pictures of what lies in the water: how each rock goes on down from its foot, the
 *        stones about it on the bottom, and the low ones that are awash. They bend with the ripples
 *        and take the water's colour with their depth.
 * foam   what the waves do at the rocks, over all of those, on the half tiles near a rock alone.
 *        A wave strikes a rock of the sea every few seconds (surge.ts): white and thick at the stone
 *        on the side it comes from, it presses through the gaps, runs a little way up a beach, and
 *        thins to threads in the lee. In a river and a lake two thin rings go out.
 */
const BELOW_VERTEX = `#version 300 es
in vec2 aPosition;
in vec2 aUV;
in vec3 aTile;
out vec2 vTile;
out vec2 vPx;
out vec2 vUv;
out float vDeep;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  vTile = aTile.xy;
  vPx = aPosition;
  vUv = aUV;
  vDeep = aTile.z;
  mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`;
const FOAM_VERTEX = `#version 300 es
in vec2 aPosition;
in vec2 aUV;
out vec2 vTile;
out vec2 vPx;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  vTile = aUV;
  vPx = aPosition;
  mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`;

const BELOW_UNIFORMS = () => ({
  // the season's light on what stands and lies
  uBelowTint: { value: new Float32Array([1, 1, 1]), type: 'vec3<f32>' as const },
});
export const belowFragment = () => `${waterHead()}
in vec2 vUv;
in float vDeep;
${declared(BELOW_UNIFORMS())}
uniform sampler2D uBelowSheet;
void main() {
  Water w = readWater();
  if (w.wet * w.seen <= 0.0) discard;
  vec2 texel = 1.0 / vec2(textureSize(uBelowSheet, 0));
  // the ripples bend what lies below them, more the deeper
  vec4 n = noiseAt(w.at + uTime * vec2(0.05, 0.03), 3.0);
  float amount = (0.35 + vDeep) * uLife;
  vec2 bend = vec2(sin(w.px.y * 0.55 + uTime * 1.5 + n.r * 9.0), 0.5 * cos(w.px.x * 0.35 - uTime * 1.2 + n.g * 9.0)) * 3.2 * amount;
  vec2 uv = vUv + bend * texel;
  // and it blurs with the depth
  float lod = max(0.0, 2.0 - log2(uZoom)) + 0.5 * vDeep;
  vec2 soft = texel * (0.5 + 1.5 * vDeep);
  vec4 t = 0.25 * (textureLod(uBelowSheet, uv + soft * vec2(1.0, 0.4), lod) + textureLod(uBelowSheet, uv + soft * vec2(-0.4, 1.0), lod)
    + textureLod(uBelowSheet, uv + soft * vec2(-1.0, -0.4), lod) + textureLod(uBelowSheet, uv + soft * vec2(0.4, -1.0), lod));
  if (t.a < 0.01) discard;
  float over = vDeep * 1.25;
  vec3 c = t.rgb * exp(-over * vec3(1.5, 0.08, 0.10)) * mix(vec3(1.0), vec3(0.95, 1.08, 1.02), near01(0.0, 0.2, vDeep));
  float a = exp(-over * 0.95) * near01(1.0, 0.7, vDeep);
  // light that plays on the tops of what lies shallow
  float web = noiseAt(w.at + (n.rg - 0.5) * 0.7 + uTime * vec2(0.03, 0.018), 5.5).b;
  c += t.a * vec3(0.55, 0.75, 0.6) * near01(0.62, 1.0, web) * 0.16 * near01(0.0, 0.12, vDeep) * (1.0 - uNight) * (1.0 - 0.7 * uRain);
  // on the sand of the edge nothing lies below the water
  finalColor = vec4(c * uBelowTint, t.a) * a * near01(-0.02, 0.12, w.shore) * w.seen;
}`;

export const FOAM_UNIFORMS = () => ({
  // the middle of the view, and where the waves are there
  uFoamSurge: { value: new Float32Array(3), type: 'vec3<f32>' as const },
});
export const foamFragment = () => `${waterHead()}
${declared(FOAM_UNIFORMS())}
uniform sampler2D uFoamRocks;
const vec3 WHITE = vec3(0.925, 0.968, 0.955);
float nearRock(vec2 p) { return textureLod(uFoamRocks, (p + 0.5) / uMap, 0.0).r; }
// threads: where a cloud passes its middle, a crooked line runs
float ridge(float v) { return 1.0 - min(1.0, abs(v - 0.5) * 5.5); }
void main() {
  Water w = readWater();
  float near = nearRock(w.p);
  if (near < 0.2 || w.seen <= 0.0 || w.shore < -0.4) discard;
  float d = (1.0 - near) * ${REACH.toFixed(2)};
  const float e = ${(1.25 / ROCKS_RES).toFixed(4)};
  vec2 slope = vec2(nearRock(w.p - vec2(e, 0.0)) - nearRock(w.p + vec2(e, 0.0)),
    nearRock(w.p - vec2(0.0, e)) - nearRock(w.p + vec2(0.0, e))) / ${((2 * 1.25) / ROCKS_RES / REACH).toFixed(4)};
  // between two stones the way out turns about: there the water is pressed through
  float steep = length(slope);
  float gap = near01(0.75, 0.25, steep) * near01(0.42, 0.12, d) * near01(0.0, 0.05, d);
  vec2 away = slope / max(steep, 0.05);
  vec4 soft = noiseAt(w.at + 4.0, 3.4);
  vec2 q = w.at + (soft.rg - 0.5) * 0.7;
  vec4 n = noiseAt(q - uTime * vec2(0.012, 0.008), 2.7);
  vec4 fine = noiseAt(q * 1.31 + 7.0 + uTime * vec2(0.010, -0.014), 1.25);
  float ragged = d + (n.r - 0.5) * 0.13 + (fine.r - 0.5) * 0.05;
  float quiet = 1.0 - w.sea;
  if (quiet > 0.02) {
    float t = fract(uTime * 0.15 + soft.g * 0.8);
    float ring = near01(0.030, 0.0, abs(ragged - 0.05)) * 0.7 * near01(0.32, 0.5, n.g)
      + near01(0.024, 0.0, abs(ragged - 0.08 - 0.20 * t)) * (1.0 - t) * 0.55 * near01(0.40, 0.58, fine.g);
    lay(w, vec3(0.76, 0.90, 0.89), ring * quiet * w.wet);
  }
  if (w.sea > 0.02) {
    float blow = near01(0.02, 0.45, uWind.z);
    float to = dot(w.p - uFoamSurge.xy, uWind.xy) + uFoamSurge.z;
    float t = min(1.0, fract(-to / ${LENGTH.toFixed(2)} + (soft.b - 0.5) * 0.06) / ${BURST.toFixed(2)});
    // 1 on the side the waves come from, 0 in the lee
    float face = near01(-0.55, 0.75, -dot(away, uWind.xy));
    face = mix(face, 0.75, gap);
    float fresh = (1.0 - t) * (1.0 - t);
    // it runs up the sand and thins out there
    float land = near01(-0.05 - (0.10 + 0.24 * fresh * face) * (0.6 + 0.8 * n.g), 0.05, w.shore);
    // air beaten into the water about it
    lay(w, vec3(0.44, 0.78, 0.75), near01(0.52, 0.04, ragged) * (0.16 + 0.44 * face * (0.35 + 0.65 * fresh)) * blow * w.wet);
    // how much of the water is white: all of it at the stone as the wave strikes, less outward
    float front = (0.09 + 0.34 * sqrt(t)) * mix(0.30, 1.0, face) * (0.55 + 0.65 * blow);
    float dense = (1.0 - ragged / front) * (0.30 + 0.66 * fresh) * mix(0.55, 1.0, face) + 0.30 * gap * blow;
    float cloth = 0.24 * n.r + 0.34 * fine.g + 0.42 * max(ridge(n.g), 0.8 * ridge(fine.r));
    float foam = near01(-0.14, 0.26, dense - 1.04 + 1.18 * cloth) * near01(front * 1.35, front * 0.8, ragged);
    // the bright broken line where it touches the stone
    float width = (0.030 + 0.050 * face) * (0.55 + 0.9 * fine.r) * (0.75 + 0.35 * sin(uTime * 1.4 + soft.r * 11.0));
    float line = near01(width, width * 0.35, d) * near01(0.30, 0.44, n.b * 0.25 + n.g * 0.75 + 0.22 * face) * mix(0.35, 1.0, face);
    // in the lee it is drawn out into threads down the wind
    float lee = (1.0 - face) * near01(0.78, 0.25, ragged) * near01(0.02, 0.10, d) * blow;
    float threads = 0.0;
    if (lee > 0.01) {
      vec2 back = uWind.xy * 0.11;
      vec2 s = w.at - uWind.xy * uTime * 0.03;
      threads = (ridge(noiseAt(s, 2.1).r) + ridge(noiseAt(s - back, 2.1).r) + ridge(noiseAt(s - 2.0 * back, 2.1).r)) / 3.0;
      threads = near01(0.50, 0.82, threads) * near01(0.42, 0.58, soft.r);
    }
    float all = max(max(foam, line), threads * lee * 0.55);
    lay(w, mix(vec3(0.66, 0.86, 0.84), WHITE, near01(0.15, 0.75, all)), all * w.sea * land * 0.97);
  }
  float a = clamp(w.alpha, 0.0, 1.0) * w.seen * uLife;
  finalColor = vec4(w.color * a, a);
}`;

const USAGE = BufferUsage.VERTEX | BufferUsage.COPY_DST;
/** Half tiles, the cells of the foam's mesh. */
const CELLS = 2;
/** `near` below which nothing of the foam shows, as a byte of the rocks' picture. */
const SHOWS = 0.2 * 255;

export interface RockWaterHost {
  /** screen offset of the water at a map point */
  elevation(x: number, y: number): number;
  revealed(x: number, y: number): boolean;
  resources: Record<string, unknown>;
}

export class RockWater {
  readonly root = new Container({ eventMode: 'none' });
  private below: Mesh<Geometry, Shader> | null = null;
  private foam: Mesh<Geometry, Shader> | null = null;
  private readonly uniforms = new UniformGroup(FOAM_UNIFORMS());
  private readonly light = new UniformGroup(BELOW_UNIFORMS());
  private seen = -1;

  constructor(
    private readonly host: RockWaterHost,
    private readonly map: { w: number; h: number },
  ) {}

  /** The programs, for the check that this machine takes them. */
  get shaders(): Shader[] {
    return [this.below, this.foam].flatMap((m) => (m?.shader ? [m.shader] : []));
  }

  update(frame: WaterFrame, rocks: { map: RockMap; source: TextureSource } | null) {
    const at = this.uniforms.uniforms.uFoamSurge as Float32Array;
    at[0] = surge.x;
    at[1] = surge.y;
    at[2] = surge.place;
    const tint = this.light.uniforms.uBelowTint as Float32Array;
    tint[0] = (frame.season >> 16) / 255;
    tint[1] = ((frame.season >> 8) & 255) / 255;
    tint[2] = (frame.season & 255) / 255;
    this.root.visible = frame.life > 0;
    if (!rocks || this.seen === frame.standingVersion) return;
    this.seen = frame.standingVersion;
    this.layBelow(frame.below);
    this.layFoam(rocks);
  }
  /** Land came in sight or moved: laid again with the next frame. */
  touch() {
    this.seen = -1;
  }

  private layBelow(pieces: readonly BelowPiece[]) {
    const old = this.below;
    this.below = null;
    if (pieces.length) {
      const n = pieces.length,
        position = new Float32Array(n * 8),
        uv = new Float32Array(n * 8),
        tile = new Float32Array(n * 12),
        index = new Uint32Array(n * 6);
      pieces.forEach((p, k) => {
        const { texture: t, scale, flip } = p,
          { x: u, y: v, width, height } = t.frame,
          sw = t.source.width,
          sh = t.source.height;
        for (let c = 0; c < 4; c++) {
          const right = c === 1 || c === 2 ? 1 : 0,
            down = c >= 2 ? 1 : 0,
            dx = (right - p.anchorX) * t.orig.width * scale * (flip ? -1 : 1),
            dy = (down - p.anchorY) * t.orig.height * scale,
            o = (k * 4 + c) * 2;
          position[o] = p.px + dx;
          position[o + 1] = p.py + dy;
          uv[o] = (u + right * width) / sw;
          uv[o + 1] = (v + down * height) / sh;
          tile[(k * 4 + c) * 3] = p.x + dx / 64 + dy / 32;
          tile[(k * 4 + c) * 3 + 1] = p.y + dy / 32 - dx / 64;
          tile[(k * 4 + c) * 3 + 2] = p.deep;
        }
        index.set(
          [0, 1, 2, 0, 2, 3].map((i) => k * 4 + i),
          k * 6,
        );
      });
      const geometry = new Geometry({
          attributes: {
            aPosition: {
              buffer: new Buffer({ data: position, usage: USAGE }),
              format: 'float32x2',
            },
            aUV: { buffer: new Buffer({ data: uv, usage: USAGE }), format: 'float32x2' },
            aTile: { buffer: new Buffer({ data: tile, usage: USAGE }), format: 'float32x3' },
          },
          indexBuffer: index,
        }),
        shader =
          old?.shader ??
          new Shader({
            glProgram: GlProgram.from({
              vertex: BELOW_VERTEX,
              fragment: belowFragment(),
              name: 'water-below',
            }),
            resources: {
              ...this.host.resources,
              belowPart: this.light,
              uBelowSheet: pieces[0].texture.source,
            },
          });
      this.below = new Mesh({ geometry, shader });
      this.root.addChildAt(this.below, 0);
    }
    if (old) {
      const { geometry } = old;
      old.destroy();
      geometry.destroy(true);
    }
  }

  private layFoam({ map: rocks, source }: { map: RockMap; source: TextureSource }) {
    const { w, h } = this.map,
      { elevation, revealed } = this.host,
      step = ROCKS_RES / CELLS,
      positions: number[] = [],
      uvs: number[] = [],
      indices: number[] = [];
    for (let j = 0; j < h * CELLS; j++)
      for (let i = 0; i < w * CELLS; i++) {
        let any = false;
        for (let b = -1; b <= step && !any; b++)
          for (let a = -1; a <= step && !any; a++) {
            const x = i * step + a,
              y = j * step + b;
            if (x < 0 || y < 0 || x >= rocks.width || y >= rocks.height) continue;
            any = rocks.pixels[(y * rocks.width + x) * 2] > SHOWS;
          }
        if (!any) continue;
        const tx = Math.floor(i / CELLS),
          ty = Math.floor(j / CELLS);
        if (!revealed(tx, ty)) continue;
        const z = elevation(tx, ty),
          k = positions.length / 2;
        for (const [a, b] of [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ]) {
          const x = (i + a) / CELLS - 0.5,
            y = (j + b) / CELLS - 0.5;
          positions.push((x - y) * 32, (x + y) * 16 + z);
          uvs.push(x, y);
        }
        indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
      }
    const old = this.foam;
    this.foam = null;
    if (indices.length) {
      const geometry = new Geometry({
          attributes: {
            aPosition: {
              buffer: new Buffer({ data: Float32Array.from(positions), usage: USAGE }),
              format: 'float32x2',
            },
            aUV: {
              buffer: new Buffer({ data: Float32Array.from(uvs), usage: USAGE }),
              format: 'float32x2',
            },
          },
          indexBuffer: Uint32Array.from(indices),
        }),
        shader =
          old?.shader ??
          new Shader({
            glProgram: GlProgram.from({
              vertex: FOAM_VERTEX,
              fragment: foamFragment(),
              name: 'water-foam',
            }),
            resources: { ...this.host.resources, foamPart: this.uniforms, uFoamRocks: source },
          });
      this.foam = new Mesh({ geometry, shader });
      this.root.addChild(this.foam);
    }
    if (old) {
      const { geometry } = old;
      old.destroy();
      geometry.destroy(true);
    }
  }

  destroy() {
    for (const m of [this.below, this.foam]) {
      if (!m) continue;
      const { geometry, shader } = m;
      m.destroy();
      geometry.destroy(true);
      shader?.destroy();
    }
    this.below = this.foam = null;
    this.root.destroy();
  }
}
