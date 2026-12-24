import {
  Mesh,
  MeshGeometry,
  RendererType,
  RenderTexture,
  Shader,
  type ImageSource,
  type Renderer,
  type TextureSource,
  UniformGroup,
} from 'pixi.js';

/**
 * The blacks of the rolling stock, lifted as a sheet of it goes to the GPU. A render of black iron
 * in shade comes out near 0, and among soft painted trees an engine then reads as a hole: no
 * boiler, no rods, no cab. A painter uses a dark slate there. The darkest tones are raised, most at
 * the bottom, leaning to slate; bare iron, paint with no colour of its own, gets its lights back
 * too, so a boiler is round again. Light and coloured paint stay as they are, and so does a soft
 * shadow on the ground (half-clear black).
 *
 * The same pass draws the sheet the way the painted houses are drawn. The vehicles' pages hold two
 * texels a world pixel where the houses' hold four, so up close an engine is soft among crisp
 * things, and the renders are flatter than the paintings: detail is brought out (`SHARP`, never by
 * more than `SHARP_MOST` a texel), the darker paint is taken down and the lighter up about the
 * middle (`CONTRAST`, on the luminance, so no colour moves), and the lower and side rims are
 * darkened (`RIM`), as the art direction asks of everything that stands. Between zooms a sheet is read from the one nearest size, not blended with the next
 * smaller one, which would halve the detail it has left.
 *
 * In winter the pass also lays snow on the roofs: a rim along the upper edge of what it draws, and
 * below it, on what is broad enough to be a roof and not a wheel or a bar, patches that follow the
 * picture's own light, which falls from above.
 *
 * It is one pass over the sheet when it is loaded and when winter comes or goes, and nothing
 * between. The files keep the
 * renders as they came: to change the tone, change the numbers here.
 */
export const SHARP = 1.7,
  SHARP_MOST = 0.22,
  CONTRAST = 0.35,
  RIM = 0.42;
const FLOOR = 32 / 255,
  KNEE = 150 / 255,
  IRON = 0.17,
  SLATE = [0.92, 1, 1.13];

const VERTEX = `#version 300 es
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  vUV = aUV;
  mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`;
const f = (n: number) => n.toFixed(5);
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uWinter;
vec4 at(ivec2 q) {
  return texelFetch(uTexture, clamp(q, ivec2(0), textureSize(uTexture, 0) - 1), 0);
}
// soft patches, 0 to 1
float grain(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec4 n = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7)),
    dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7)), dot(i + 1.0, vec2(127.1, 311.7)))) * 43758.5453);
  return mix(mix(n.x, n.y, f.x), mix(n.z, n.w, f.x), f.y);
}
void main() {
  vec4 p = texture(uTexture, vUV);
  if (p.a < 0.004) {
    finalColor = p;
    return;
  }
  vec3 c = p.rgb / p.a;
  // what stands round this texel: frames lie a clear texel apart, so nothing of another shows
  ivec2 q = ivec2(vUV * vec2(textureSize(uTexture, 0)));
  vec4 left = at(q + ivec2(-1, 0)), right = at(q + ivec2(1, 0)),
    up = at(q + ivec2(0, -1)), down = at(q + ivec2(0, 1)),
    round4 = 2.0 * (left + right + up + down) + at(q + ivec2(-1, -1)) + at(q + ivec2(1, -1))
      + at(q + ivec2(-1, 1)) + at(q + ivec2(1, 1));
  vec3 crisp = round4.a > 1.0
    ? clamp((c - round4.rgb / round4.a) * ${f(SHARP)}, -${f(SHARP_MOST)}, ${f(SHARP_MOST)})
    : vec3(0.0);
  float rim = clamp((p.a - 0.5) * 2.0, 0.0, 1.0)
    * max(1.0 - down.a, 0.6 * (1.0 - min(left.a, right.a)));
  float luma = dot(c, vec3(0.299, 0.587, 0.114));
  float t = clamp(luma / ${f(KNEE)}, 0.0, 1.0);
  float chroma = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  float iron = clamp(1.6 - chroma * 10.2, 0.0, 1.0);
  float raised = luma * (1.0 + ${f(IRON)} * iron * 4.0 * t * (1.0 - t))
    + ${f(FLOOR)} * (1.0 - t) * (1.0 - t);
  float solid = clamp((p.a - 0.47) / 0.35, 0.0, 1.0);
  c = clamp(c + (raised - luma) * solid * vec3(${SLATE.map(f).join(', ')}), 0.0, 1.0);
  c = clamp(c + crisp, 0.0, 1.0);
  float tone = dot(c, vec3(0.299, 0.587, 0.114));
  c *= 1.0 + ${f(CONTRAST)} * solid * (tone * tone * (3.0 - 2.0 * tone) - tone) / max(tone, 0.08);
  c = clamp(c * (1.0 - ${f(RIM)} * rim), 0.0, 1.0);
  if (uWinter > 0.5) {
    // snow on what has nothing over it, a world px or two deep
    // clear above and up to the left: a roof's edge, not the upright side of a cab
    float open = (1.0 - at(q + ivec2(0, -6)).a) * (1.0 - at(q + ivec2(-2, -6)).a);
    float snow = open * clamp((p.a - 0.6) * 3.0, 0.0, 1.0);
    // the roof behind that edge: sky a little way up, the body going on below and to both sides
    float near = 1.0 - min(min(at(q + ivec2(0, -8)).a, at(q + ivec2(0, -13)).a),
      at(q + ivec2(0, -18)).a);
    float broad = at(q + ivec2(-7, 0)).a * at(q + ivec2(7, 0)).a * at(q + ivec2(0, 12)).a;
    // what is lighter than the paint round it faces the sky
    float facing = smoothstep(-0.035, 0.05,
      luma - dot(round4.rgb / max(round4.a, 0.001), vec3(0.299, 0.587, 0.114)));
    // in a few broad patches with a clear edge: flecks read as dirt, a thin wash as a pink roof
    float cover = 0.85 * grain(vec2(q) * vec2(0.034, 0.068)) + 0.2 * facing;
    float patches = smoothstep(0.42, 0.5, cover);
    float lying = near * broad * patches * 0.92 * clamp((p.a - 0.6) * 3.0, 0.0, 1.0);
    // the edge's snow lies in the same patches, fuller where they are
    snow = max(snow * (0.45 + 0.45 * patches), lying);
    // thinner towards its edge, where it takes the sky's blue
    vec3 white = mix(vec3(0.66, 0.77, 0.95), vec3(0.93, 0.96, 1.0), smoothstep(0.5, 0.66, cover));
    c = mix(c, white * (0.78 + 0.22 * luma), snow);
  }
  finalColor = vec4(c * p.a, p.a);
}`;

/** Whether the file `page` of an atlas holds vehicles' paint; a sheet of lit windows is light. */
export function isStockPage(page: string) {
  return /^rolling(-|$)/.test(page) && !page.includes('-lit-');
}

export class IronTone {
  /** What each toned sheet was made from, to make it again when the graphics context is lost. */
  private readonly made = new Map<RenderTexture, ImageSource>();
  private readonly season = new UniformGroup({ uWinter: { value: 0, type: 'f32' } });

  constructor(private readonly renderer: Renderer) {
    renderer.runners.contextChange.add(this);
  }

  /** The sheet to draw `page` from: toned when it holds vehicles, `source` itself when not. */
  tone(page: string, source: ImageSource): TextureSource {
    if (!isStockPage(page) || this.renderer.type !== RendererType.WEBGL) return source;
    const target = RenderTexture.create({
      width: source.pixelWidth,
      height: source.pixelHeight,
      resolution: 1,
      scaleMode: source.scaleMode,
      autoGenerateMipmaps: source.autoGenerateMipmaps,
    });
    // drawn once, so it must not be dropped as unused: nothing would draw it again
    target.source.autoGarbageCollect = false;
    target.source.style.mipmapFilter = 'nearest';
    // the sheet as it came is read once, texel for texel
    source.autoGenerateMipmaps = false;
    this.made.set(target, source);
    this.draw(target, source);
    target.source.once('destroy', () => {
      this.made.delete(target);
      source.destroy();
    });
    return target.source;
  }

  /** Winter comes or goes: the sheets there are, are drawn again from their images. */
  turn(winter: boolean) {
    const value = winter ? 1 : 0;
    if (this.season.uniforms.uWinter === value) return;
    this.season.uniforms.uWinter = value;
    this.season.update();
    for (const [target, source] of this.made) this.draw(target, source);
  }

  /** Called by the renderer when it has a new graphics context: the pictures drawn are gone. */
  contextChange() {
    if (this.made.size)
      requestAnimationFrame(() => {
        for (const [target, source] of this.made) this.draw(target, source);
      });
  }

  private draw(target: RenderTexture, source: ImageSource) {
    const { width: w, height: h } = target;
    const shader = Shader.from({
      gl: { vertex: VERTEX, fragment: FRAGMENT, name: 'iron-tone' },
      resources: { uTexture: source, uSampler: source.style, season: this.season },
    });
    const geometry = new MeshGeometry({
      positions: new Float32Array([0, 0, w, 0, w, h, 0, h]),
      uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    const quad = new Mesh({ geometry, shader });
    this.renderer.render({ container: quad, target, clear: true, clearColor: [0, 0, 0, 0] });
    if (target.source.autoGenerateMipmaps) target.source.updateMipmaps();
    // only the image is kept, not its copy on the GPU
    source.unload();
    quad.destroy();
    geometry.destroy();
    shader.destroy();
  }
}
