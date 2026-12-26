import type { WebGLRenderer } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/** A source of the stand-in card: rows of premultiplied or straight texels. */
interface Held {
  width: number;
  height: number;
  px: Uint8Array;
}

vi.mock('pixi.js', () => {
  class TextureSource {
    pixelWidth: number;
    pixelHeight: number;
    px: Uint8Array;
    autoGarbageCollect = true;
    constructor(o: { width?: number; height?: number; resource?: Held }) {
      this.pixelWidth = o.width ?? o.resource!.width;
      this.pixelHeight = o.height ?? o.resource!.height;
      this.px = new Uint8Array(this.pixelWidth * this.pixelHeight * 4);
    }
    destroy() {}
  }
  class ImageSource extends TextureSource {
    constructor(o: { resource: Held }) {
      super(o);
      // the upload of an element premultiplies, rounding to the nearest
      this.px = premultiply(o.resource.px);
    }
  }
  const made = (o: object) => ({ ...o, destroy: () => {} });
  return {
    TextureSource,
    ImageSource,
    RenderTexture: { create: (o: object) => ({ source: new TextureSource(o) }) },
    Shader: { from: (o: object) => made(o) },
    Geometry: class {
      readonly attributes: object;
      constructor(o: { attributes: object }) {
        this.attributes = o.attributes;
      }
      destroy() {}
    },
    State: { for2d: () => ({}) },
    Mesh: class {
      constructor(
        readonly of: {
          geometry: { attributes: object };
          shader: { gl: { vertex: string }; resources: { uTexture: unknown } };
        },
      ) {}
      destroy() {}
    },
  };
});
vi.mock('./mipLevels', () => ({ releaseRenderTarget: () => {} }));

const premultiply = (px: Uint8Array) =>
  px.map((v, i) => (i % 4 === 3 ? v : Math.floor((v * px[i - (i % 4) + 3] + 127) / 255)));

import { BitmapSheets } from './bitmapSheets';

afterEach(() => vi.unstubAllGlobals());

/** A WebGL2 card as far as the strips and the test read use it. */
function card({ skips = true, throws = false } = {}) {
  let bound: Held & { pixelWidth: number; pixelHeight: number },
    attached: { px: Uint8Array },
    skip = 0;
  const drawn: { geometry: string[]; vertex: string }[] = [];
  const strips: [number, number][] = [],
    state = { skip: () => skip };
  const gl = {
    UNPACK_SKIP_ROWS: 1,
    pixelStorei: (_: number, v: number) => (skip = v),
    texSubImage2D: (...a: unknown[]) => {
      if (throws) throw new Error('lost');
      const [y, w, h, bitmap] = [a[3], a[4], a[5], a[8]] as [number, number, number, Held];
      strips.push([y, h]);
      const from = (skips ? skip : 0) * w * 4;
      bound.px.set(bitmap.px.subarray(from, from + w * h * 4), y * w * 4);
    },
    createFramebuffer: () => ({}),
    deleteFramebuffer: () => {},
    framebufferTexture2D: (_a: number, _b: number, _c: number, t: { px: Uint8Array }) =>
      (attached = t),
    readPixels: (...a: unknown[]) => (a[6] as Uint8Array).set(attached.px),
  };
  const renderer = {
    gl,
    texture: {
      unbind: () => {},
      bind: (s: never) => (bound = s),
      initSource: () => {},
      getGlSource: (s: { px: Uint8Array }) => ({ texture: s }),
    },
    renderTarget: { adaptor: { bindFramebuffer: () => {} } },
    render: ({ container, target }: never) => {
      const { geometry, shader } = (
        container as {
          of: { geometry: { attributes: object }; shader: { gl: { vertex: string } } };
        }
      ).of;
      drawn.push({ geometry: Object.keys(geometry.attributes), vertex: shader.gl.vertex });
      const straight = (container as { of: { shader: { resources: { uTexture: Held } } } }).of
        .shader.resources.uTexture;
      (target as { source: Held }).source.px.set(premultiply(straight.px));
    },
  } as unknown as WebGLRenderer;
  return { renderer, strips, state, drawn };
}

/** The browser round the test picture: a canvas, its file, an element and a bitmap of it. */
function browser() {
  let picture: Held;
  vi.stubGlobal('document', {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({
        createImageData: (width: number, height: number) => ({
          width,
          height,
          data: new Uint8Array(width * height * 4),
        }),
        putImageData: (d: { width: number; height: number; data: Uint8Array }) =>
          (picture = { width: d.width, height: d.height, px: d.data }),
      }),
      toBlob: (done: (b: object) => void) => done({}),
    }),
  });
  vi.stubGlobal(
    'Image',
    class {
      src = '';
      get width() {
        return picture.width;
      }
      get height() {
        return picture.height;
      }
      get px() {
        return picture.px;
      }
      decode = async () => {};
    },
  );
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} });
  vi.stubGlobal('fetch', async () => ({ blob: async () => ({}) }));
  vi.stubGlobal('createImageBitmap', async () => ({ ...picture, close: () => {} }));
  return () => picture;
}

describe('a bitmap on its way to the card', () => {
  const bitmap = { width: 8, height: 10, px: new Uint8Array(320) } as unknown as ImageBitmap;

  it('goes up in strips that cover every row once, and leaves no rows skipped', () => {
    const { renderer, strips, state } = card();
    const upload = new BitmapSheets(renderer).upload(bitmap, 4);
    expect([upload.step(), upload.step(), upload.step()]).toEqual([false, false, true]);
    expect(strips).toEqual([
      [0, 4],
      [4, 4],
      [8, 2],
    ]);
    expect(state.skip()).toBe(0);
  });

  it('leaves no rows skipped when a strip fails', () => {
    const { renderer, state } = card({ throws: true });
    const upload = new BitmapSheets(renderer).upload(bitmap, 4);
    expect(() => upload.step()).toThrow('lost');
    expect(state.skip()).toBe(0);
  });
});

describe('the pass that premultiplies', () => {
  it('hands its shader the attributes it takes and no others', () => {
    const { renderer, drawn } = card();
    const upload = new BitmapSheets(renderer).upload({
      width: 8,
      height: 8,
      px: new Uint8Array(256),
    } as unknown as ImageBitmap);
    while (!upload.step());
    upload.draw('nearest', false);
    const taken = [...drawn[0].vertex.matchAll(/^in \w+ (\w+);/gm)].map((m) => m[1]);
    expect(taken).toEqual(['aPosition']);
    expect(drawn[0].geometry).toEqual(taken);
  });
});

describe('the trial of a browser', () => {
  it('passes where strips start at their rows, with a picture whose rows all differ', async () => {
    const picture = browser();
    const { renderer, strips } = card();
    expect(await new BitmapSheets(renderer).matchesElement()).toBe(true);
    expect(strips.length).toBeGreaterThan(2);
    const { px, width, height } = picture();
    const rows = new Set(
      Array.from({ length: height }, (_, y) => px.slice(y * width * 4, (y + 1) * width * 4).join()),
    );
    expect(rows.size).toBe(height);
  });

  it('fails where a strip is read from the first row whatever was asked', async () => {
    browser();
    expect(await new BitmapSheets(card({ skips: false }).renderer).matchesElement()).toBe(false);
  });

  it('fails where there is no createImageBitmap', async () => {
    browser();
    vi.stubGlobal('createImageBitmap', undefined);
    expect(await new BitmapSheets(card().renderer).matchesElement()).toBe(false);
  });
});
