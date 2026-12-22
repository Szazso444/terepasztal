import {
  Buffer,
  BufferUsage,
  Container,
  Geometry,
  GlProgram,
  Mesh,
  Shader,
  UniformGroup,
  type Texture,
  type TextureSource,
} from 'pixi.js';

/**
 * What stands in the water seen upside down in it, broken by the ripples: the boats, and a
 * harbour's house where its quay faces the camera. Every picture is laid in its place each frame,
 * all those of one atlas page in one draw. A picture is a frame of the atlas turned over; which one
 * shows the thing from below is for the caller to say.
 */
/** Pictures a page can take at a time. */
const MOST = 24;
/** Numbers to a corner: place, place in the page, the page's columns it may read, depth, cover, tile. */
const STRIDE = 10;

const VERTEX = `#version 300 es
in vec2 aPosition;
in vec2 aUV;
in vec2 aSpan;
in vec2 aLie;
in vec2 aTile;
out vec2 vTile;
out vec2 vPx;
out vec2 vUV;
out vec2 vSpan;
out vec2 vLie;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  vPx = aPosition;
  vUV = aUV;
  vSpan = aSpan;
  vLie = aLie;
  vTile = aTile;
  mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vPx;
in vec2 vUV;
in vec2 vSpan;
in vec2 vLie;
in vec2 vTile;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform sampler2D uShore;
uniform float uClock;
uniform float uStir;
uniform float uTexel;
float hash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1137));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x * 7.13);
}
float cloud(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  // down from the water's line in world pixels
  float down = vLie.x;
  float slant = vPx.y + sin(vPx.x * 0.16 + uClock * 0.7) * 0.9;
  float wave = sin(slant * 1.75 - uClock * 2.0) + 0.7 * sin(slant * 0.8 + uClock * 1.3);
  float x = clamp(vUV.x + wave * uTexel * uStir * (0.35 + 0.05 * max(down, 0.0)), vSpan.x, vSpan.y);
  vec4 c = texture(uTexture, vec2(x, vUV.y));
  // the ripples' far sides show the sky in place of it: long slim gaps, more of them further down
  float gaps = 0.62 * cloud(vec2(vPx.x * 0.085 + uClock * 0.22, slant * 0.62 - uClock * 0.55) + 61.0)
    + 0.38 * cloud(vec2(vPx.x * 0.19 - uClock * 0.31, slant * 1.25 + uClock * 0.4) + 17.0);
  float keep = smoothstep(-0.10, 0.16, gaps - 0.27 - 0.0085 * max(down, 0.0) * uStir);
  // none on the land, and little in the clear edge
  float water = smoothstep(0.53, 0.68, texture(uShore, vTile).r);
  float a = keep * water * vLie.y * smoothstep(-0.6, 0.8, down) * exp(-max(down, 0.0) * 0.030);
  finalColor = vec4(mix(c.rgb, c.a * vec3(0.07, 0.36, 0.41), 0.16) * vec3(1.02, 1.08, 1.08), c.a) * a;
}`;

interface Page {
  mesh: Mesh<Geometry, Shader>;
  data: Float32Array;
  buffer: Buffer;
  uniforms: UniformGroup;
  used: number;
}

export class Mirrors {
  readonly root = new Container({ eventMode: 'none' });
  private shore: { near: TextureSource; w: number; h: number } | null = null;
  private readonly pages = new Map<TextureSource, Page>();

  constructor() {
    this.root.on('destroyed', () => {
      for (const p of this.pages.values()) p.mesh.shader?.destroy();
      this.pages.clear();
    });
  }

  get count() {
    let n = 0;
    for (const p of this.pages.values()) if (p.used) n++;
    return n;
  }

  /**
   * Starts a frame: nothing is mirrored until it is laid again. `shore` is the water field's
   * picture `near` and the map's size, `stir` how far the ripples break what they show.
   */
  begin(clock: number, stir: number, shore: { near: TextureSource; w: number; h: number }) {
    this.follow(shore);
    for (const p of this.pages.values()) {
      p.used = 0;
      p.uniforms.uniforms.uClock = clock;
      p.uniforms.uniforms.uStir = stir;
    }
  }
  /** The field was worked out again: its old picture is gone. */
  follow(shore: { near: TextureSource; w: number; h: number }) {
    if (shore.near !== this.shore?.near)
      for (const p of this.pages.values()) p.mesh.shader!.resources.uShore = shore.near;
    this.shore = shore;
  }
  /** Ends it: what was laid goes to the graphics card. */
  end() {
    for (const p of this.pages.values()) {
      p.mesh.visible = p.used > 0;
      if (!p.used) continue;
      p.data.fill(0, p.used * 4 * STRIDE);
      p.buffer.update();
    }
  }

  private page(source: TextureSource): Page {
    let p = this.pages.get(source);
    if (p) return p;
    const data = new Float32Array(MOST * 4 * STRIDE),
      index = new Uint32Array(MOST * 6);
    for (let k = 0; k < MOST; k++)
      index.set(
        [0, 1, 2, 0, 2, 3].map((c) => k * 4 + c),
        k * 6,
      );
    const buffer = new Buffer({ data, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST }),
      at = (offset: number) => ({
        buffer,
        format: 'float32x2' as const,
        stride: STRIDE * 4,
        offset: offset * 4,
      }),
      geometry = new Geometry({
        attributes: { aPosition: at(0), aUV: at(2), aSpan: at(4), aLie: at(6), aTile: at(8) },
        indexBuffer: index,
      }),
      uniforms = new UniformGroup({
        uClock: { value: 0, type: 'f32' },
        uStir: { value: 1, type: 'f32' },
        uTexel: { value: 1 / source.width, type: 'f32' },
      }),
      shader = new Shader({
        glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'water-mirror' }),
        resources: { uTexture: source, uShore: this.shore!.near, mirror: uniforms },
      }),
      mesh = new Mesh({ geometry, shader });
    // it is laid all over the view: never culled by where its corners were
    mesh.cullable = false;
    this.root.addChild(mesh);
    p = { mesh, data, buffer, uniforms, used: 0 };
    this.pages.set(source, p);
    return p;
  }

  /**
   * Lays `texture` upside down with its anchor at (x, y), world pixels, over map point (tx, ty): what is `t` above the anchor
   * comes to lie `t` below it. `skew` leans it for a wall that runs off slantwise: world pixels down
   * for each to the right. The picture shows from `from` pixels below the line through the anchor,
   * leaned by `edge` in the same way.
   */
  lay(
    texture: Texture,
    anchorX: number,
    anchorY: number,
    x: number,
    y: number,
    tx: number,
    ty: number,
    cover: number,
    skew = 0,
    from = 0,
    edge = 0,
  ) {
    const p = this.page(texture.source);
    if (p.used >= MOST || cover <= 0) return;
    const { x0, y0, x1, x2, y2 } = texture.uvs,
      left = -anchorX * texture.width,
      right = left + texture.width,
      top = anchorY * texture.height,
      bottom = top - texture.height;
    let o = p.used++ * 4 * STRIDE;
    for (let k = 0; k < 4; k++) {
      const east = k === 1 || k === 2,
        south = k > 1,
        dx = east ? right : left,
        dy = (south ? bottom : top) + skew * dx;
      p.data[o++] = x + dx;
      p.data[o++] = y + dy;
      p.data[o++] = east ? x1 : x0;
      p.data[o++] = south ? y2 : y0;
      p.data[o++] = Math.min(x0, x2) + 0.5 / texture.source.width;
      p.data[o++] = Math.max(x0, x2) - 0.5 / texture.source.width;
      p.data[o++] = dy - from - edge * dx;
      p.data[o++] = cover;
      p.data[o++] = (tx + dx / 64 + dy / 32 + 0.5) / this.shore!.w;
      p.data[o++] = (ty + dy / 32 - dx / 64 + 0.5) / this.shore!.h;
    }
  }
}
