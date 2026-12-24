import type { TextureSource, WebGLRenderer } from 'pixi.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AtlasImage, PageSource } from './atlas';
import { DROP_AFTER_MS, STANDIN_LEVEL } from './residency';
import { VehicleTextures } from './vehicleTextures';

/** the finest level each source has on the card */
const levels = new Map<TextureSource, number>();
vi.mock('./mipLevels', () => ({
  residentLevel: (_: unknown, s: TextureSource) => levels.get(s) ?? -1,
  installLevels: (_: unknown, into: TextureSource, from: TextureSource, level: number) => {
    if (levels.get(from)! <= level) levels.set(into, level);
  },
  releaseRenderTarget: () => {},
}));

beforeEach(() => levels.clear());

function setup() {
  let time = 0;
  const renderer = {
    texture: { initSource: (s: TextureSource) => levels.set(s, levels.get(s) ?? 0) },
  } as unknown as WebGLRenderer;
  const textures = new VehicleTextures(renderer, () => time);
  const made: string[] = [];
  const read = async (file: string): Promise<AtlasImage> =>
    ({ image: {}, frames: {}, resolution: 2, file }) as unknown as AtlasImage;
  const make = (_: AtlasImage, file: string) => {
    made.push(file);
    const source = {
      style: { mipmapFilter: 'nearest' },
      destroyed: false,
      destroy() {
        this.destroyed = true;
      },
    };
    return source as unknown as TextureSource;
  };
  /** A frame with the camera at (x, 0) and the vehicles where `at` puts them. */
  const frame = async (at: Record<string, number>, x = 0, zoom = 2) => {
    time += 16;
    textures.look({
      view: { x: x - 400, y: -300, w: 800, h: 600 },
      zoom,
      targetZoom: zoom,
      resolution: 1,
      speed: 0,
    });
    textures.begin();
    for (const [stem, tile] of Object.entries(at)) textures.see(tile, -tile, 0, stem);
    textures.end();
    textures.step();
    await new Promise((done) => setTimeout(done));
  };
  return {
    textures,
    made,
    frame,
    load: (stem: string, files: string[]) => textures.load(stem, files, read, make),
    wait: (ms: number) => (time += ms),
  };
}

const levelsOf = (pages: PageSource[] | string) =>
  (pages as PageSource[]).map((p) => levels.get(p.source));

describe('the vehicle sheets on the card', () => {
  it('load one page at a time, those in view first, each to the level wanted', async () => {
    const { made, frame, load } = setup();
    const far = load('far', ['far-1']),
      near = load('near', ['near-1', 'near-2']);
    const at = { far: 500, near: 0 };
    await frame(at);
    expect(made).toEqual([]);
    await frame(at);
    expect(made).toEqual(['near-1']);
    for (let i = 0; i < 2; i++) await frame(at);
    expect(made).toEqual(['near-1', 'near-2']);
    for (let i = 0; i < 2; i++) await frame(at);
    expect(made).toEqual(['near-1', 'near-2', 'far-1']);
    expect(levelsOf(await near)).toEqual([0, 0]);
    expect(levelsOf(await far)).toEqual([STANDIN_LEVEL]);
  });

  it('are cut a while after they leave the view and made again when they are back', async () => {
    const { made, frame, load, wait } = setup();
    const pages = load('a', ['a-1']);
    for (let i = 0; i < 3; i++) await frame({ a: 0 });
    await frame({ a: 0 }, 5000);
    expect(levelsOf(await pages)).toEqual([0]);
    wait(DROP_AFTER_MS);
    await frame({ a: 0 }, 5000);
    expect(levelsOf(await pages)).toEqual([STANDIN_LEVEL]);
    for (let i = 0; i < 3; i++) await frame({ a: 0 });
    expect(levelsOf(await pages)).toEqual([0]);
    expect(made).toEqual(['a-1', 'a-1']);
  });

  it('are drawn again one a frame for a new season, the resident sheets first', async () => {
    const { textures, made, frame, load } = setup();
    const pages = load('a', ['a-1']);
    for (let i = 0; i < 3; i++) await frame({ a: 0 });
    const resident = { destroyed: false } as TextureSource,
      draw = vi.fn();
    // a lost context's resident sheets are drawn at once by the caller
    expect(textures.defer(resident, draw, true)).toBe(false);
    expect(textures.defer(resident, draw, false)).toBe(true);
    expect(textures.defer(((await pages) as PageSource[])[0].source, draw, false)).toBe(true);
    await frame({ a: 0 });
    expect(draw).toHaveBeenCalledTimes(1);
    expect(made).toEqual(['a-1']);
    await frame({ a: 0 });
    await frame({ a: 0 });
    expect(made).toEqual(['a-1', 'a-1']);
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it('give up a load whole when one of its pages cannot be read', async () => {
    const { textures, frame } = setup();
    const result = textures.load('a', ['a-1'], async () => 'missing', vi.fn());
    for (let i = 0; i < 3; i++) await frame({});
    expect(await result).toBe('missing');
  });
});
