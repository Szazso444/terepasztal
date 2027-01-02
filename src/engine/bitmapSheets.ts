import {
  ImageSource,
  Geometry,
  Mesh,
  RenderTexture,
  Shader,
  State,
  TextureSource,
  type WebGLRenderer,
} from 'pixi.js';
import { releaseRenderTarget } from './mipLevels';

/**
 * A sheet's picture decoded off the main thread and put on the card with the texels an image element
 * puts there.
 *
 * `createImageBitmap` decodes a file as the element does, to straight alpha, but its own
 * premultiplying rounds otherwise than the upload of an element does, and WebGL does not premultiply
 * a bitmap. So the bitmap goes up straight and one pass premultiplies it in whole numbers, as the
 * upload of an element rounds: `(c * a + 127) / 255`. A large bitmap goes up in strips, one a frame. Whether this browser's element path does round
 * so is tried once (`matchesElement`); where it does not, sheets go up from their elements.
 */

const VERTEX = `#version 300 es
in vec2 aPosition;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
out vec4 finalColor;
uniform highp sampler2D uTexture;
void main() {
  uvec4 t = uvec4(texelFetch(uTexture, ivec2(gl_FragCoord.xy), 0) * 255.0 + 0.5);
  finalColor = vec4(vec3((t.rgb * t.a + 127u) / 255u), float(t.a)) / 255.0;
}`;

/**
 * Texels of a bitmap put on the card in one go: the copy holds the main thread, and a whole sheet of
 * 4096 by 4096 holds it eight times as long as a strip.
 */
export const STRIP_TEXELS = 1 << 21;

/** Rows of a strip when the browser is tried, so that its small picture goes up in several. */
const TEST_ROWS = 64;

export interface SheetUpload {
  /** puts up the next strip; true once the whole bitmap is up */
  step(): boolean;
  /** the picture premultiplied, after the last step */
  draw(scaleMode: TextureSource['scaleMode'], mipmaps: boolean): TextureSource;
  /** lets the straight copy go */
  destroy(): void;
}

export class BitmapSheets {
  constructor(private readonly renderer: WebGLRenderer) {}

  /** The picture of `image`'s file, straight, decoded off the main thread. */
  async decode(image: { src: string }): Promise<ImageBitmap> {
    const file = await (await fetch(image.src)).blob();
    return createImageBitmap(file, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  }

  /** `bitmap` on its way to the card, a strip of `rows` rows at a time. */
  upload(
    bitmap: ImageBitmap,
    rows = Math.max(1, Math.floor(STRIP_TEXELS / bitmap.width)),
  ): SheetUpload {
    const renderer = this.renderer;
    const { width, height } = bitmap;
    const straight = new TextureSource({
      width,
      height,
      scaleMode: 'nearest',
      autoGenerateMipmaps: false,
      autoGarbageCollect: false,
    });
    let row = 0;
    return {
      step: () => {
        const gl = renderer.gl as WebGL2RenderingContext,
          textures = renderer.texture;
        // unbound first, so that binding it also makes its unit the one written to
        textures.unbind(straight);
        textures.bind(straight, 0);
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS, row);
        try {
          gl.texSubImage2D(
            gl.TEXTURE_2D,
            0,
            0,
            row,
            width,
            Math.min(rows, height - row),
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            bitmap,
          );
        } finally {
          // PixiJS uploads from the first row and never sets this
          gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
        }
        row += rows;
        return row >= height;
      },
      draw: (scaleMode, mipmaps) => this.premultiply(straight, scaleMode, mipmaps),
      destroy: () => straight.destroy(),
    };
  }

  /** A source holding `straight` premultiplied, to draw a sheet from; its mipmaps are not made. */
  private premultiply(
    straight: TextureSource,
    scaleMode: TextureSource['scaleMode'],
    mipmaps: boolean,
  ) {
    const { pixelWidth: width, pixelHeight: height } = straight;
    const target = RenderTexture.create({
      width,
      height,
      resolution: 1,
      scaleMode,
      autoGenerateMipmaps: mipmaps,
    });
    target.source.autoGarbageCollect = false;
    const state = State.for2d();
    // each texel is written once, as it is
    state.blend = false;
    const shader = Shader.from({
      gl: { vertex: VERTEX, fragment: FRAGMENT, name: 'premultiply-sheet' },
      resources: { uTexture: straight },
    });
    // positions alone, as the shader takes: it reads by the pixel it writes
    const geometry = new Geometry({
      attributes: {
        aPosition: { buffer: [0, 0, width, 0, width, height, 0, height], format: 'float32x2' },
      },
      indexBuffer: [0, 1, 2, 0, 2, 3],
    });
    const quad = new Mesh({ geometry, shader, state });
    this.renderer.render({ container: quad, target, clear: true, clearColor: [0, 0, 0, 0] });
    releaseRenderTarget(this.renderer, target.source);
    quad.destroy();
    geometry.destroy();
    shader.destroy();
    return target.source;
  }

  /**
   * Whether a picture decoded and drawn this way has the texels its image element uploads, in this
   * browser: tried on a picture with every alpha over many colours, no two rows alike, put up in
   * strips as a sheet is, so that a browser that does not start a strip at its row fails too.
   */
  async matchesElement(): Promise<boolean> {
    if (typeof createImageBitmap !== 'function') return false;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const context = canvas.getContext('2d');
    if (!context) return false;
    const data = context.createImageData(256, 256);
    for (let i = 0; i < 65536; i++)
      data.data.set([i & 255, (i * 7 + (i >> 8)) & 255, 255 - (i & 255), i >> 8], i * 4);
    context.putImageData(data, 0, 0);
    const file = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 1));
    if (!file) return false;
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const element = new ImageSource({ resource: image });
      this.renderer.texture.initSource(element);
      const bitmap = await this.decode(image);
      const upload = this.upload(bitmap, TEST_ROWS);
      while (!upload.step());
      const drawn = upload.draw('nearest', false);
      upload.destroy();
      const same = equal(this.read(element), this.read(drawn));
      bitmap.close();
      element.destroy();
      drawn.destroy();
      return same;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  private read(source: TextureSource): Uint8Array {
    const gl = this.renderer.gl;
    const adaptor = this.renderer.renderTarget.adaptor as unknown as {
      bindFramebuffer(framebuffer: WebGLFramebuffer | null): void;
    };
    const held = this.renderer.texture.getGlSource(source);
    const framebuffer = gl.createFramebuffer();
    adaptor.bindFramebuffer(framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, held.texture, 0);
    const texels = new Uint8Array(source.pixelWidth * source.pixelHeight * 4);
    gl.readPixels(0, 0, source.pixelWidth, source.pixelHeight, gl.RGBA, gl.UNSIGNED_BYTE, texels);
    adaptor.bindFramebuffer(null);
    gl.deleteFramebuffer(framebuffer);
    return texels;
  }
}

const equal = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((v, i) => v === b[i]);
