import type { TextureSource, WebGLRenderer } from 'pixi.js';

/**
 * Level 0 back on a texture that was cut to level 1 (`engine/mipLevels.ts`), without uploading or
 * making the coarser levels again: they are still the picture's own.
 */

/** The GL texture of a source, with the note mipLevels.ts keeps on a cut one. */
interface Held {
  texture: WebGLTexture;
  width: number;
  height: number;
  internalFormat: number;
  format: number;
  type: number;
  level?: number;
}

/**
 * `into` holds levels 1 and coarser; `top` is level 0 of the same picture, uploaded. A new texture
 * takes level 0 from `top` and the rest from `into`, texel for texel. Does nothing where a level
 * cannot be read (the context is lost).
 */
export function putTopLevel(renderer: WebGLRenderer, into: TextureSource, top: TextureSource) {
  const gl = renderer.gl as WebGL2RenderingContext,
    textures = renderer.texture,
    adaptor = renderer.renderTarget.adaptor as unknown as {
      bindFramebuffer(framebuffer: WebGLFramebuffer | null): void;
    };
  const held = textures.getGlSource(into) as unknown as Held,
    above = textures.getGlSource(top) as unknown as Held;
  if (held.level !== 1 || held.width !== -1) return;
  const count = into.mipLevelCount;
  const texture = gl.createTexture()!,
    framebuffer = gl.createFramebuffer();
  textures.unbind(into);
  textures.unbind(top);
  let whole = true;
  try {
    adaptor.bindFramebuffer(framebuffer);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (let l = 0; l < count && whole; l++) {
      const w = Math.max(1, into.pixelWidth >> l),
        h = Math.max(1, into.pixelHeight >> l);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        l ? held.texture : above.texture,
        l ? l - 1 : 0,
      );
      whole = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      if (!whole) break;
      gl.texImage2D(gl.TEXTURE_2D, l, held.internalFormat, w, h, 0, held.format, held.type, null);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, l, 0, 0, 0, 0, w, h);
    }
  } catch (error) {
    whole = false;
    throw error;
  } finally {
    adaptor.bindFramebuffer(null);
    gl.deleteFramebuffer(framebuffer);
    if (!whole) gl.deleteTexture(texture);
  }
  if (!whole) return;
  gl.deleteTexture(held.texture);
  held.texture = texture;
  held.level = 0;
  // the filters and wrapping of the source's style, on the new texture
  into.emit('styleChange', into);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, 0);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, count - 1);
}
