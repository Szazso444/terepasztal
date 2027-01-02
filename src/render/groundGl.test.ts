import { describe, expect, it } from 'vitest';
import {
  GlRenderTargetAdaptor,
  GlRenderTargetSystem,
  GlTexture,
  GlTextureSystem,
  RendererType,
  type TextureSource,
  type WebGLRenderer,
} from 'pixi.js';
import { groundCard, type GroundRenderer } from './groundDetail';
import { putTopLevel } from './groundGl';

/** A WebGL 2 renderer made of PixiJS's own classes, as far as the card reaches into them. */
function renderer() {
  const target = new GlRenderTargetSystem({
    runners: { contextChange: { add() {} } },
    gc: { addCollection() {}, addResource() {} },
    canvas: {},
    view: {},
  } as never);
  return {
    type: RendererType.WEBGL as number,
    gl: {},
    context: { webGLVersion: 2 },
    texture: Object.create(GlTextureSystem.prototype) as object,
    renderTarget: target as { adaptor: object },
  };
}
const card = (r: ReturnType<typeof renderer>) => groundCard(r as unknown as GroundRenderer);

describe('what the card needs of PixiJS', () => {
  it('is all there in this version: this fails when PixiJS drops one of the members', () => {
    const r = renderer();
    expect(r.renderTarget.adaptor).toBeInstanceOf(GlRenderTargetAdaptor);
    expect(card(r)).not.toBeNull();
  });

  it('includes what a GL texture notes of itself', () => {
    const held = new GlTexture({} as WebGLTexture) as unknown as object;
    for (const name of ['texture', 'width', 'height', 'internalFormat', 'format', 'type', 'target'])
      expect(held, name).toHaveProperty(name);
  });

  it('gives no card without WebGL 2, or with a member gone', () => {
    const one = renderer();
    one.context.webGLVersion = 1;
    expect(card(one)).toBeNull();
    for (const gone of ['getGlSource', 'unbind']) {
      const r = renderer();
      Object.defineProperty(r.texture, gone, { value: undefined });
      expect(card(r), gone).toBeNull();
    }
    const r = renderer();
    r.renderTarget.adaptor = {};
    expect(card(r)).toBeNull();
    expect(card({ ...renderer(), type: RendererType.WEBGPU })).toBeNull();
  });
});

/** A GL that keeps what each texture's levels hold, as far as copying between them goes. */
function fakeGl() {
  type Tex = { name: string; levels: Map<number, string> };
  const gl = {
    TEXTURE_2D: 1,
    FRAMEBUFFER: 2,
    COLOR_ATTACHMENT0: 3,
    FRAMEBUFFER_COMPLETE: 4,
    TEXTURE_BASE_LEVEL: 5,
    TEXTURE_MAX_LEVEL: 6,
    made: [] as Tex[],
    deleted: [] as unknown[],
    params: [] as [number, number][],
    sizes: [] as string[],
    framebuffer: null as object | null,
    broken: false,
    throws: false,
    bound: null as Tex | null,
    read: null as null | { tex: Tex; level: number },
    createTexture() {
      const tex = { name: `made${this.made.length}`, levels: new Map() };
      this.made.push(tex);
      return tex;
    },
    createFramebuffer: () => ({}),
    deleteFramebuffer() {},
    deleteTexture(t: unknown) {
      this.deleted.push(t);
    },
    bindTexture(_: number, t: Tex) {
      this.bound = t;
    },
    framebufferTexture2D(_f: number, _a: number, _t: number, tex: Tex, level: number) {
      this.read = { tex, level };
    },
    checkFramebufferStatus() {
      return this.broken ? 0 : 4;
    },
    texImage2D(_t: number, level: number, _i: number, w: number, h: number) {
      if (this.throws) throw new Error('out of memory');
      this.sizes[level] = `${w}x${h}`;
    },
    copyTexSubImage2D(_t: number, level: number) {
      const { tex, level: from } = this.read!;
      this.bound!.levels.set(level, tex.levels.get(from)!);
    },
    texParameteri(_t: number, name: number, value: number) {
      this.params.push([name, value]);
    },
  };
  return gl;
}

/** A texture cut to level 1 and its level 0 uploaded apart, on a fake GL. */
function cutAndTop() {
  const gl = fakeGl();
  const tex = (name: string, levels: [number, string][]) => ({ name, levels: new Map(levels) });
  const held = {
    texture: tex('held', [
      [0, 'L1'],
      [1, 'L2'],
      [2, 'L3'],
    ]),
    width: -1,
    height: -1,
    level: 1,
  };
  const above = { texture: tex('above', [[0, 'L0']]), width: 8, height: 8 };
  const events: string[] = [];
  const into = {
    pixelWidth: 8,
    pixelHeight: 6,
    mipLevelCount: 4,
    emit: (name: string) => events.push(name),
  };
  const top = {};
  const binds: (object | null)[] = [];
  const webgl = {
    gl,
    texture: { getGlSource: (s: object) => (s === into ? held : above), unbind() {} },
    renderTarget: { adaptor: { bindFramebuffer: (f: object | null) => void binds.push(f) } },
  };
  const put = () =>
    putTopLevel(
      webgl as unknown as WebGLRenderer,
      into as unknown as TextureSource,
      top as TextureSource,
    );
  return { gl, held, events, binds, put };
}

describe('putTopLevel', () => {
  it('makes a texture of level 0 and the levels already held, and lets the old one go', () => {
    const { gl, held, events, binds, put } = cutAndTop();
    const old = held.texture;
    put();
    const made = gl.made[0];
    expect(held.texture).toBe(made);
    expect(held.level).toBe(0);
    expect([0, 1, 2, 3].map((l) => made.levels.get(l))).toEqual(['L0', 'L1', 'L2', 'L3']);
    expect(gl.sizes).toEqual(['8x6', '4x3', '2x1', '1x1']);
    expect(gl.deleted).toEqual([old]);
    expect(gl.params).toEqual([
      [gl.TEXTURE_BASE_LEVEL, 0],
      [gl.TEXTURE_MAX_LEVEL, 3],
    ]);
    expect(events).toEqual(['styleChange']);
    expect(binds.at(-1)).toBeNull();
  });

  it('leaves the texture as it was where a level cannot be read or made', () => {
    for (const fault of ['broken', 'throws'] as const) {
      const { gl, held, binds, put } = cutAndTop();
      const old = held.texture;
      gl[fault] = true;
      if (fault === 'throws') expect(put).toThrow('out of memory');
      else put();
      expect(held.texture, fault).toBe(old);
      expect(held.level).toBe(1);
      expect(gl.deleted).toEqual([gl.made[0]]);
      expect(binds.at(-1), 'no framebuffer stays bound').toBeNull();
    }
  });
});
