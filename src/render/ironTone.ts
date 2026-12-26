import {
  Mesh,
  MeshGeometry,
  RendererType,
  RenderTexture,
  Shader,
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
 * In winter the pass also lays snow on the roofs: white along the upper edge of what is broad
 * enough to be a roof and not a wheel or a bar, and below it large patches with a clean edge, the
 * vents and the collectors' feet left clear.
 *
 * It is one pass over the sheet when it is loaded and when winter comes or goes, and nothing
 * between; a vehicle's own sheet is also passed again when it is put back on the card in detail
 * (`src/engine/vehicleTextures.ts`). The files keep the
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
/** how deep a roof is under its far edge, texels */
const int ROOF = 22;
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
    // the roof top: broad, with the body under it (not a wheel, a bar or a rail) and the sky
    // within a roof's depth above it; its lower edge runs clean along the roof's own
    float broad = at(q + ivec2(-5, 0)).a * at(q + ivec2(5, 0)).a * at(q + ivec2(0, 12)).a;
    float solid1 = clamp((p.a - 0.6) * 3.0, 0.0, 1.0);
    float roof = step(at(q + ivec2(0, -ROOF)).a, 0.5) * step(0.5, broad);
    // fittings stand clear of it, with a little bare roof round them: vents, a collector's feet
    vec3 grey = vec3(0.299, 0.587, 0.114);
    float busy = 0.0;
    // averaged over a patch round the texel, so that what is left bare has a smooth edge and no
    // specks
    for (int i = -2; i <= 2; i++)
      for (int j = -1; j <= 1; j++) {
        ivec2 o = q + ivec2(i * 2, j * 2);
        busy += max(abs(dot(at(o + ivec2(-2, 0)).rgb - at(o + ivec2(2, 0)).rgb, grey)),
          abs(dot(at(o + ivec2(0, -2)).rgb - at(o + ivec2(0, 2)).rgb, grey))) / 15.0;
      }
    float bare = smoothstep(0.17, 0.2, busy);
    // large calm patches over about two thirds of it; the far edge is white all along
    float patches = smoothstep(0.34, 0.38, grain(vec2(q) * vec2(0.045, 0.07)));
    float edge = step(at(q + ivec2(0, -7)).a, 0.5) * step(0.5, broad);
    float cover = max(edge, roof * patches) * (1.0 - bare * (1.0 - edge)) * solid1;
    // its thin lower border in the sky's blue
    vec3 white = mix(vec3(0.94, 0.97, 1.0), vec3(0.76, 0.82, 0.92),
      step(0.5, at(q + ivec2(0, -ROOF + 3)).a) * (1.0 - edge));
    c = mix(c, white * (0.88 + 0.12 * luma), cover * 0.96);
  }
  finalColor = vec4(c * p.a, p.a);
}`;

/** Whether the file `page` of an atlas holds vehicles' paint; a sheet of lit windows is light. */
export function isStockPage(page: string) {
  return /^rolling(-|$)/.test(page) && !page.includes('-lit-');
}

/**
 * Draws a sheet again from its image: into itself, or with `aside` into a new one, which is
 * returned for the caller to put in its place.
 */
export type Redraw = (aside?: boolean) => TextureSource;

export class IronTone {
  /** What each toned sheet was made from, to make it again when the graphics context is lost. */
  private readonly made = new Map<RenderTexture, TextureSource>();
  private readonly season = new UniformGroup({ uWinter: { value: 0, type: 'f32' } });
  /**
   * Takes over a sheet that is to be drawn again, to do it in its turn; false leaves it to be done
   * now. `lost` says the graphics context is new, so the sheet holds nothing until it is drawn.
   */
  defer: ((target: TextureSource, draw: Redraw, lost: boolean) => boolean) | null = null;

  constructor(private readonly renderer: Renderer) {
    renderer.runners.contextChange.add(this);
  }

  /** The sheet to draw `page` from: toned when it holds vehicles, `source` itself when not. */
  tone(page: string, source: TextureSource): TextureSource {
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
    this.redrawAll(false);
  }

  /** Called by the renderer when it has a new graphics context: the pictures drawn are gone. */
  contextChange() {
    if (this.made.size) requestAnimationFrame(() => this.redrawAll(true));
  }

  private redrawAll(lost: boolean) {
    for (const [target, source] of this.made) {
      const draw: Redraw = (aside = false) => {
        if (!this.made.has(target)) return target.source;
        const into = aside ? this.blank(target.source) : target;
        this.draw(into, source);
        return into.source;
      };
      if (!this.defer?.(target.source, draw, lost)) draw();
    }
  }

  /** A sheet like `of` to draw into aside, to be put in its place later. */
  private blank(of: TextureSource) {
    const next = RenderTexture.create({
      width: of.pixelWidth,
      height: of.pixelHeight,
      resolution: 1,
      scaleMode: of.scaleMode,
      autoGenerateMipmaps: of.autoGenerateMipmaps,
    });
    next.source.autoGarbageCollect = false;
    next.source.style.mipmapFilter = 'nearest';
    return next;
  }

  private draw(target: RenderTexture, source: TextureSource) {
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
