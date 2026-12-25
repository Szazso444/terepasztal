/**
 * The grass in the wind: every tuft of the painted ground bends with the gusts that travel over the
 * map (`gustAt`), so that one is seen running through a meadow. The blades are bent on the graphics
 * card: a chunk's tufts stay one mesh, whose vertices know where their tuft stands and how far up
 * the blade they are.
 */
import { Geometry, Mesh, MeshSimple, Shader, Texture, UniformGroup } from 'pixi.js';
import type { WindState } from '../sim/wind';
import { TUFT_LINE, TUFT_WIDTH, type TuftField, type TuftMesh } from './grassTufts';
import { GUST_PACE } from './lifeMotion';

const f = (n: number) => n.toFixed(4);
const VERTEX = `#version 300 es
in vec2 aPosition;
in vec3 aSway;
in vec4 aColour;
out vec3 vColour;
out float vSide;
uniform mat3 uProjectionMatrix, uWorldTransformMatrix, uTransformMatrix;
// the wind's strength, its direction over the screen, and the time
uniform vec4 uWind;
// as gustAt (lifeMotion.ts)
float gustAt(vec2 p) {
  float t = uWind.w;
  float u = dot(p, uWind.yz) - ${f(GUST_PACE)} * t, v = p.y * uWind.y - p.x * uWind.z;
  float a = sin(u / 61.0 + 1.3 * sin(v / 173.0 + t * 0.21));
  float b = sin(u / 37.0 + 1.7 + 0.9 * sin(v / 97.0 - t * 0.17));
  float g = 0.5 + 0.27 * a + 0.13 * b + 0.1 * sin(v / 251.0 + u / 409.0 + t * 0.05);
  return g * g * (3.0 - 2.0 * g);
}
void main() {
  // px from the blade's middle line: its quads have a side at every other vertex (grassTufts.ts)
  vSide = (gl_VertexID & 1) == 0 ? ${f(TUFT_WIDTH / 2)} : ${f(-TUFT_WIDTH / 2)};
  float s = uWind.x, gust = s > 0.0 ? gustAt(aSway.xy) : 0.0;
  // no two tufts keep step
  float own = fract(sin(dot(floor(aSway.xy), vec2(12.9898, 78.233))) * 43758.5453) * 6.2832;
  float shiver = sin(uWind.w * (5.0 + own * 0.3) + own);
  float lean = s * (0.22 + 0.75 * gust) + s * (0.08 + 0.2 * gust) * shiver;
  vec2 bend = vec2(uWind.y * lean, 0.45 * uWind.z * lean + 0.3 * lean * lean);
  vec2 at = aPosition + aSway.z * bend;
  mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((m * vec3(at, 1.0)).xy, 0.0, 1.0);
  // bent over, a blade shows its pale side
  vColour = aColour.rgb * (1.0 + 0.55 * s * gust * gust);
}`;
const FRAGMENT = `#version 300 es
precision mediump float;
in vec3 vColour;
in float vSide;
out vec4 finalColor;
uniform vec4 uColor;
uniform vec4 uWorldColorAlpha;
void main() {
  // the blade covers part of the pixels along its edge, so that it never shows steps
  float edge = clamp((${f(TUFT_LINE / 2)} - abs(vSide)) / max(fwidth(vSide), 0.0001) + 0.5, 0.0, 1.0);
  vec4 c = uColor * uWorldColorAlpha * edge;
  finalColor = vec4(min(c.rgb * vColour, vec3(c.a)), c.a);
}`;

export class GrassWind {
  private readonly wind = new UniformGroup({
    uWind: { value: new Float32Array(4), type: 'vec4<f32>' },
  });
  private shader: Shader | null = null;
  private t = 0;
  private readonly calm =
    globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

  /** `dt` seconds later (0 while the game is paused), in this wind. */
  update(dt: number, wind: WindState) {
    if (this.calm) return;
    this.t += dt;
    const u = this.wind.uniforms.uWind;
    u[0] = wind.strength;
    u[1] = wind.dir.x;
    u[2] = wind.dir.y;
    u[3] = this.t;
    this.wind.update();
  }

  /** A chunk's tufts, bending. The mesh owns its geometry: `drop` lets both go. */
  mesh(m: TuftField): Mesh<Geometry, Shader> {
    const mesh = new Mesh<Geometry, Shader>({
      geometry: new Geometry({
        attributes: {
          aPosition: { buffer: m.positions, format: 'float32x2' },
          aSway: { buffer: m.sway, format: 'float32x3' },
          aColour: { buffer: m.colours, format: 'unorm8x4' },
        },
        indexBuffer: m.indices,
      }),
      shader: (this.shader ??= Shader.from({
        gl: { vertex: VERTEX, fragment: FRAGMENT, name: 'grass-wind' },
        resources: { wind: this.wind },
      })),
    });
    mesh.alpha = m.alpha;
    return mesh;
  }
  /** The tufts of one colour where there is no WebGL: they stand still. */
  still(m: TuftMesh): MeshSimple {
    const mesh = new MeshSimple({
      texture: Texture.WHITE,
      vertices: m.positions,
      uvs: new Float32Array(m.positions.length),
      indices: m.indices,
    });
    mesh.tint = m.colour;
    mesh.alpha = m.alpha;
    return mesh;
  }

  destroy() {
    this.shader?.destroy();
    this.shader = null;
  }
}
