import {
  Mesh,
  MeshGeometry,
  RendererType,
  RenderTexture,
  Shader,
  type ImageSource,
  type Renderer,
  type TextureSource,
} from 'pixi.js';

/**
 * The blacks of the rolling stock, lifted as a sheet of it goes to the GPU. A render of black iron
 * in shade comes out near 0, and among soft painted trees an engine then reads as a hole: no
 * boiler, no rods, no cab. A painter uses a dark slate there. The darkest tones are raised, most at
 * the bottom, leaning to slate; bare iron, paint with no colour of its own, gets its lights back
 * too, so a boiler is round again. Light and coloured paint stay as they are, and so does a soft
 * shadow on the ground (half-clear black).
 *
 * It is one pass over the sheet when it is loaded, and nothing after that. The files keep the
 * renders as they came: to change the tone, change the numbers here.
 */
const FLOOR = 32 / 255,
  KNEE = 150 / 255,
  IRON = 0.17,
  SLATE = [0.92, 1, 1.13];

const VERTEX = `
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
const FRAGMENT = `
precision highp float;
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uTexture;
void main() {
  vec4 p = texture(uTexture, vUV);
  if (p.a < 0.004) {
    finalColor = p;
    return;
  }
  vec3 c = p.rgb / p.a;
  float luma = dot(c, vec3(0.299, 0.587, 0.114));
  float t = clamp(luma / ${f(KNEE)}, 0.0, 1.0);
  float chroma = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  float iron = clamp(1.6 - chroma * 10.2, 0.0, 1.0);
  float raised = luma * (1.0 + ${f(IRON)} * iron * 4.0 * t * (1.0 - t))
    + ${f(FLOOR)} * (1.0 - t) * (1.0 - t);
  float solid = clamp((p.a - 0.47) / 0.35, 0.0, 1.0);
  c = clamp(c + (raised - luma) * solid * vec3(${SLATE.map(f).join(', ')}), 0.0, 1.0);
  finalColor = vec4(c * p.a, p.a);
}`;

/** Whether the file `page` of an atlas holds vehicles' paint; a sheet of lit windows is light. */
export function isStockPage(page: string) {
  return /^rolling(-|$)/.test(page) && !page.includes('-lit-');
}

export class IronTone {
  /** What each toned sheet was made from, to make it again when the graphics context is lost. */
  private readonly made = new Map<RenderTexture, ImageSource>();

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
      resources: { uTexture: source, uSampler: source.style },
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
