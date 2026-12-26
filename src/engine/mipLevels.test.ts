import {
  GlRenderTargetAdaptor,
  GlTexture,
  RenderTargetSystem,
  Texture,
  TextureSource,
  type WebGLRenderer,
} from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { canCutLevels, installLevels, releaseRenderTarget, residentLevel } from './mipLevels';

interface Tex {
  name: string;
  /** what each level of the texture holds: its size and the picture it was copied from */
  levels: Record<number, string>;
  deleted?: boolean;
}

/** A WebGL2 context and PixiJS's parts round it, as far as the cut uses them. */
function fake({ complete = true } = {}) {
  let made = 0,
    bound: Tex | null = null,
    attached = '',
    checks = 0;
  const texture = (name = `t${++made}`): Tex => ({ name, levels: {} });
  const gl = {
    FRAMEBUFFER_COMPLETE: 1,
    createTexture: () => texture(),
    createFramebuffer: () => ({}),
    deleteFramebuffer: () => {},
    deleteTexture: (t: Tex) => (t.deleted = true),
    bindTexture: (_: number, t: Tex) => (bound = t),
    framebufferTexture2D: (_a: number, _b: number, _c: number, t: Tex, level: number) =>
      (attached = `${t.name}:${level}`),
    checkFramebufferStatus: () => (checks++, complete ? 1 : 0),
    texImage2D: (_t: number, level: number, _i: number, w: number, h: number) =>
      (bound!.levels[level] = `${w}x${h}`),
    copyTexSubImage2D: (_t: number, level: number) => (bound!.levels[level] += ` of ${attached}`),
    texParameteri: (_t: number, name: string, value: number) => void params.set(name, value),
    TEXTURE_MAX_LEVEL: 'max',
    TEXTURE_BASE_LEVEL: 'base',
  };
  const params = new Map<string, number>();
  const renderer = {
    uid: 7,
    gl,
    context: { webGLVersion: 2 },
    texture: {
      getGlSource: (s: TextureSource) => (s._gpuData as Record<number, unknown>)[7],
      unbind: () => {},
    },
    renderTarget: {
      adaptor: { bindFramebuffer: () => {} },
      _onRenderSurfaceDestroy: (s: unknown) => released.push(s),
    },
  } as unknown as WebGLRenderer;
  const released: unknown[] = [];
  /** A source of 12x5 with its four levels on the card, as PixiJS leaves one. */
  const source = (name: string) => {
    const held = { texture: texture(name), width: 12, height: 5 };
    const s = {
      _gpuData: { 7: held },
      pixelWidth: 12,
      pixelHeight: 5,
      mipLevelCount: 4,
      emit: () => {},
    } as unknown as TextureSource;
    return { s, held: held as typeof held & { level?: number } };
  };
  return { renderer, source, params, released, asked: () => checks };
}

describe('cutting a sheet to a level', () => {
  it('copies the level and the coarser ones, size for size', () => {
    const { renderer, source, params } = fake(),
      a = source('a'),
      whole = a.held.texture;
    installLevels(renderer, a.s, a.s, 1);
    expect(a.held.texture.levels).toEqual({
      0: '6x2 of a:1',
      1: '3x1 of a:2',
      2: '1x1 of a:3',
    });
    expect(whole.deleted).toBe(true);
    expect([a.held.width, a.held.level, params.get('max')]).toEqual([-1, 1, 2]);
    expect(residentLevel(renderer, a.s)).toBe(1);
  });

  it('counts the levels of a picture already cut from where it starts', () => {
    const { renderer, source } = fake(),
      a = source('a');
    installLevels(renderer, a.s, a.s, 1);
    const cut = a.held.texture.name;
    installLevels(renderer, a.s, a.s, 2);
    expect(a.held.texture.levels).toEqual({ 0: `3x1 of ${cut}:1`, 1: `1x1 of ${cut}:2` });
    // what it does not hold cannot be put back from itself
    const kept = a.held.texture;
    installLevels(renderer, a.s, a.s, 0);
    installLevels(renderer, a.s, a.s, 2);
    expect(a.held.texture).toBe(kept);
  });

  it('takes a finer level from another picture of the sheet', () => {
    const { renderer, source } = fake(),
      a = source('a'),
      whole = source('whole');
    installLevels(renderer, a.s, a.s, 3);
    installLevels(renderer, a.s, whole.s, 0);
    expect(a.held.texture.levels[0]).toBe('12x5 of whole:0');
    expect(residentLevel(renderer, a.s)).toBe(0);
  });

  it('leaves the sheet whole when the framebuffer cannot be read', () => {
    const { renderer, source } = fake({ complete: false }),
      a = source('a'),
      whole = a.held.texture;
    installLevels(renderer, a.s, a.s, 1);
    expect(a.held.texture).toBe(whole);
    expect(whole.deleted).toBeUndefined();
    expect(residentLevel(renderer, a.s)).toBe(0);
  });

  it('asks the card whether it can read only until it once can', () => {
    const { renderer, source, asked } = fake(),
      a = source('a'),
      b = source('b');
    installLevels(renderer, a.s, a.s, 1);
    installLevels(renderer, b.s, b.s, 2);
    expect(asked()).toBe(1);
    expect(b.held.texture.levels[0]).toBe('3x1 of b:2');
  });

  it('leaves the sheet whole when what the card holds is not known', () => {
    const { renderer, source } = fake(),
      a = source('a'),
      b = source('b'),
      whole = a.held.texture;
    (b.held as unknown as { texture: unknown }).texture = undefined;
    installLevels(renderer, a.s, b.s, 1);
    installLevels(renderer, b.s, a.s, 1);
    expect(residentLevel(renderer, b.s)).toBe(-1);
    expect(residentLevel(renderer, { _gpuData: undefined } as unknown as TextureSource)).toBe(-1);
    expect(a.held.texture).toBe(whole);
    expect(whole.deleted).toBeUndefined();
  });

  it('is for a WebGL2 renderer that has the parts it uses', () => {
    const { renderer, source, released } = fake(),
      a = source('a');
    expect(canCutLevels(renderer, a.s)).toBe(true);
    releaseRenderTarget(renderer, a.s);
    expect(released).toEqual([a.s]);
    const without = (change: object) => ({ ...renderer, ...change }) as unknown as WebGLRenderer;
    expect(canCutLevels(without({ context: { webGLVersion: 1 } }), a.s)).toBe(false);
    const bare = without({ renderTarget: { adaptor: {} } });
    expect(canCutLevels(bare, a.s)).toBe(false);
    expect(() => releaseRenderTarget(bare, a.s)).not.toThrow();
  });
});

describe('the parts of PixiJS the cut reaches into', () => {
  it('are there in the version installed', () => {
    const source = new TextureSource({ width: 4, height: 4 });
    expect(source._gpuData, 'TextureSource._gpuData').toEqual({});
    expect(Texture.EMPTY.source._gpuData).toBeDefined();
    expect(
      typeof (RenderTargetSystem.prototype as unknown as Record<string, unknown>)
        ._onRenderSurfaceDestroy,
      'RenderTargetSystem._onRenderSurfaceDestroy',
    ).toBe('function');
    expect(
      typeof GlRenderTargetAdaptor.prototype.bindFramebuffer,
      'GlRenderTargetAdaptor.bindFramebuffer',
    ).toBe('function');
    const held = new GlTexture({} as WebGLTexture) as unknown as Record<string, unknown>;
    for (const field of [
      'texture',
      'width',
      'height',
      'target',
      'internalFormat',
      'format',
      'type',
    ])
      expect(held[field], `GlTexture.${field}`).toBeDefined();
    expect([held.width, held.height]).toEqual([-1, -1]);
  });
});
