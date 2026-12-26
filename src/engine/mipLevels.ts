import type { TextureSource, WebGLRenderer } from 'pixi.js';

/**
 * The one place that reaches into PixiJS's WebGL texture system (8.20): it exchanges the WebGL
 * texture behind a `TextureSource` for one that starts at a coarser mipmap level. The source, its
 * size and every texture's UVs stay as they are; the card holds fewer texels for them. Every level
 * kept is copied texel for texel from the picture it comes from, none is made again.
 */

/** The GL texture of a source, with what is noted here on one that has been cut down. */
interface Held {
  texture: WebGLTexture;
  width: number;
  height: number;
  target: number;
  internalFormat: number;
  format: number;
  type: number;
  /** the level of the source that is level 0 of the texture */
  level?: number;
}

/**
 * The contexts a level has once been read in through a framebuffer. Asking again (the framebuffer's
 * status) makes the main thread wait for all the card has in hand, so it is asked only until the
 * first yes.
 */
const readable = new WeakSet<WebGL2RenderingContext>();

const heldBy = (renderer: WebGLRenderer, source: TextureSource) =>
  (source._gpuData as Record<number, Held | undefined> | undefined)?.[renderer.uid];

interface TargetSystem {
  _onRenderSurfaceDestroy?: (source: TextureSource) => void;
  adaptor: { bindFramebuffer?: (framebuffer: WebGLFramebuffer | null) => void };
}

/**
 * Whether levels can be cut on this renderer: WebGL2, and PixiJS has the parts reached into here.
 * `sample` is any source.
 */
export function canCutLevels(renderer: WebGLRenderer, sample: TextureSource): boolean {
  const system = renderer.renderTarget as unknown as TargetSystem | undefined;
  return (
    renderer.context?.webGLVersion === 2 &&
    typeof system?._onRenderSurfaceDestroy === 'function' &&
    typeof system.adaptor?.bindFramebuffer === 'function' &&
    !!sample._gpuData
  );
}

/** The finest level of `source` on the card; -1 when nothing of it is there, or it is unknown. */
export function residentLevel(renderer: WebGLRenderer, source: TextureSource): number {
  const held = heldBy(renderer, source);
  if (!held?.texture) return -1;
  // an upload by PixiJS makes it whole again, and notes the size
  return held.level !== undefined && held.width === -1 ? held.level : 0;
}

/**
 * Let go of the framebuffer PixiJS made to draw into `source`: while one holds a texture, the card
 * keeps its storage though the texture is deleted.
 */
export function releaseRenderTarget(renderer: WebGLRenderer, source: TextureSource) {
  (renderer.renderTarget as unknown as TargetSystem)._onRenderSurfaceDestroy?.(source);
}

/**
 * Put levels `level` and coarser of the picture of `from` behind `into` (they may be the same
 * source; both are of one size). Does nothing when `from` holds no level that fine, or when what
 * either holds is not known: the sheet then stays whole.
 */
export function installLevels(
  renderer: WebGLRenderer,
  into: TextureSource,
  from: TextureSource,
  level: number,
) {
  const gl = renderer.gl as WebGL2RenderingContext,
    textures = renderer.texture,
    { adaptor } = renderer.renderTarget as unknown as TargetSystem;
  if (!adaptor.bindFramebuffer) return;
  const read = textures.getGlSource(from) as unknown as Held;
  const base = residentLevel(renderer, from),
    count = from.mipLevelCount;
  if (base < 0 || base > level || level >= count) return;
  if (into === from && level === base) return;
  const held = textures.getGlSource(into) as unknown as Held;
  if (residentLevel(renderer, into) < 0) return;
  const texture = gl.createTexture()!,
    framebuffer = gl.createFramebuffer();
  textures.unbind(into);
  textures.unbind(from);
  adaptor.bindFramebuffer!(framebuffer);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  let whole = true;
  for (let l = level; l < count && whole; l++) {
    const w = Math.max(1, from.pixelWidth >> l),
      h = Math.max(1, from.pixelHeight >> l);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      read.texture,
      l - base,
    );
    if (!readable.has(gl)) {
      whole = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      if (!whole) break;
      readable.add(gl);
    }
    gl.texImage2D(
      gl.TEXTURE_2D,
      l - level,
      held.internalFormat,
      w,
      h,
      0,
      held.format,
      held.type,
      null,
    );
    gl.copyTexSubImage2D(gl.TEXTURE_2D, l - level, 0, 0, 0, 0, w, h);
  }
  adaptor.bindFramebuffer!(null);
  gl.deleteFramebuffer(framebuffer);
  if (!whole) {
    // the context is lost or the format cannot be read: the source stays as it is
    gl.deleteTexture(texture);
    return;
  }
  gl.deleteTexture(held.texture);
  held.texture = texture;
  held.width = held.height = -1;
  held.level = level;
  // the filters and wrapping of the source's style, on the new texture
  into.emit('styleChange', into);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, 0);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, count - 1 - level);
}

/**
 * Hand `into` the texture of `from`, a source of one size with it, in one exchange: `from` is left
 * with an empty one, to be destroyed. A framebuffer on `into` still holds its old texture, so it is
 * let go of (`releaseRenderTarget`).
 */
export function moveLevels(renderer: WebGLRenderer, into: TextureSource, from: TextureSource) {
  const gl = renderer.gl as WebGL2RenderingContext,
    textures = renderer.texture;
  textures.unbind(into);
  textures.unbind(from);
  const held = textures.getGlSource(into) as unknown as Held;
  const given = textures.getGlSource(from) as unknown as Held;
  const level = residentLevel(renderer, from);
  if (level < 0 || !held.texture) return;
  releaseRenderTarget(renderer, into);
  gl.deleteTexture(held.texture);
  held.texture = given.texture;
  held.width = held.height = -1;
  held.level = level;
  given.texture = gl.createTexture()!;
}
