import type { TextureSource, WebGLRenderer } from 'pixi.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AtlasImage, PageSource } from './atlas';
import type { BitmapSheets } from './bitmapSheets';
import { STANDIN_LEVEL, VIEW_MARGIN, sheetBytes } from './residency';
import {
  APPLY_BUDGET_MS,
  DECODED_BYTES,
  DECODED_BYTES_IN_VIEW,
  LOAD_BUDGET_MOST_MS,
  LOAD_BUDGET_MS,
  SHEETS_AHEAD,
  TURN_WAIT_MS,
  VehicleTextures,
} from './vehicleTextures';

/** the finest level each source has on the card */
const levels = new Map<TextureSource, number>();
vi.mock('./mipLevels', () => ({
  residentLevel: (_: unknown, s: TextureSource) => levels.get(s) ?? -1,
  installLevels: (_: unknown, into: TextureSource, from: TextureSource, level: number) => {
    if (levels.get(from)! <= level) levels.set(into, level);
  },
  releaseRenderTarget: () => {},
  moveLevels: (_: unknown, into: TextureSource, from: TextureSource) =>
    levels.set(into, levels.get(from)!),
}));

beforeEach(() => levels.clear());

/** How the sheets of a test are made: what one costs, how it is blended and how large it is. */
interface Sheets {
  cost?: number;
  filter?: 'nearest' | 'linear';
  width?: number;
  height?: number;
  budget?: number;
}

function setup({
  cost = LOAD_BUDGET_MS + 1,
  filter = 'nearest',
  width = 4096,
  height = 4096,
  budget = 0,
}: Sheets = {}) {
  let time = 0;
  const renderer = {
    texture: { initSource: (s: TextureSource) => levels.set(s, levels.get(s) ?? 0) },
  } as unknown as WebGLRenderer;
  const textures = new VehicleTextures(
    renderer,
    () => time,
    () => budget,
  );
  const made: string[] = [],
    asked: string[] = [];
  /** reads held back until released, when a test holds them */
  const held: (() => void)[] = [];
  let holding = false;
  const read = (file: string) => {
    asked.push(file);
    const picture = { image: {}, frames: {}, resolution: 2 } as unknown as AtlasImage;
    return new Promise<AtlasImage>((done) => {
      if (holding) held.push(() => done(picture));
      else done(picture);
    });
  };
  const make = (_: AtlasImage, file: string) => {
    made.push(file);
    time += cost;
    const source = {
      style: { mipmapFilter: filter },
      pixelWidth: width,
      pixelHeight: height,
      destroyed: false,
      destroy() {
        this.destroyed = true;
      },
    };
    return source as unknown as TextureSource;
  };
  const settled = () => new Promise((done) => setTimeout(done));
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
    await settled();
  };
  return {
    textures,
    made,
    asked,
    frame,
    load: (stem: string, files: string[]) => textures.load(stem, files, read, make),
    hold: () => (holding = true),
    release: async () => {
      holding = false;
      for (const done of held.splice(0)) done();
      await settled();
    },
    wait: (ms: number) => (time += ms),
  };
}

const levelsOf = (pages: PageSource[] | string) =>
  (pages as PageSource[]).map((p) => levels.get(p.source));

const files = (stem: string, n: number) => Array.from({ length: n }, (_, i) => `${stem}-${i + 1}`);

describe('the loading of vehicle sheets', () => {
  it('fetches several at once and applies one a frame, those in view first', async () => {
    const { made, asked, frame, load } = setup();
    const far = load('far', ['far-1']),
      near = load('near', ['near-1', 'near-2']);
    const at = { far: 500, near: 0 };
    await frame(at);
    expect(asked).toEqual(['near-1', 'near-2', 'far-1']);
    expect(made).toEqual([]);
    for (const done of [['near-1'], ['near-1', 'near-2'], ['near-1', 'near-2', 'far-1']]) {
      await frame(at);
      expect(made).toEqual(done);
    }
    expect(levelsOf(await near)).toEqual([0, 0]);
    expect(levelsOf(await far)).toEqual([STANDIN_LEVEL]);
  });

  it('applies in one frame as many as fit its time', async () => {
    const { made, frame, load } = setup({ cost: LOAD_BUDGET_MS / 2 - 4 });
    void load('a', files('a', 5));
    await frame({ a: 0 });
    await frame({ a: 0 });
    expect(made).toHaveLength(3);
  });

  it('gives a sheet that is only made fine again less of a frame than one missing', async () => {
    const { made, frame, load } = setup({ cost: APPLY_BUDGET_MS + 1 });
    void load('a', files('a', 3));
    for (let i = 0; i < 5; i++) await frame({ a: 0 });
    for (let i = 0; i < 3; i++) await frame({ a: 0 }, 5000);
    await frame({ a: 0 });
    await frame({ a: 0 });
    expect(made).toHaveLength(4);
  });

  it('gives loads more of a long frame, up to a limit', async () => {
    const { made, frame, load, wait } = setup({ cost: LOAD_BUDGET_MS });
    void load('a', files('a', 20));
    await frame({ a: 0 });
    wait(10_000);
    await frame({ a: 0 });
    expect(made).toHaveLength(Math.ceil(LOAD_BUDGET_MOST_MS / LOAD_BUDGET_MS));
  });

  it('holds only so many prepared, more of them for what comes into view', async () => {
    const { made, asked, frame, load, hold } = setup();
    hold();
    void load('far', files('far', SHEETS_AHEAD + 3));
    await frame({ far: 500 });
    await frame({ far: 500 });
    expect(asked).toHaveLength(SHEETS_AHEAD);
    void load('near', files('near', 3));
    await frame({ far: 500, near: 0 });
    expect(asked).toHaveLength(SHEETS_AHEAD);
    expect(made).toEqual([]);
  });

  it('bounds the bytes of the decoded sheets that wait', async () => {
    const whole = 4096 * 4096 * 4;
    const { textures, asked, frame, load, hold } = setup();
    textures.bitmaps = {
      decode: () => new Promise(() => {}),
    } as unknown as BitmapSheets;
    hold();
    void load('far', files('far', 20));
    await frame({ far: 500 });
    await frame({ far: 500 });
    expect(asked).toHaveLength(DECODED_BYTES / whole);
    void load('near', files('near', 20));
    await frame({ far: 500, near: 0 });
    expect(asked).toHaveLength(DECODED_BYTES_IN_VIEW / whole);
  });

  it('goes by what is urgent when a sheet is applied, not when it was asked for', async () => {
    const { made, frame, load } = setup();
    void load('a', ['a-1']);
    void load('b', ['b-1']);
    await frame({ a: 0, b: 500 });
    await frame({ a: 0, b: 500 }, 32000);
    expect(made).toEqual(['b-1']);
  });

  it('gives up a load whole when one of its files cannot be read', async () => {
    const { textures, frame, made } = setup();
    const read = async (file: string) =>
      file === 'a-2'
        ? 'missing'
        : ({ image: {}, frames: {}, resolution: 2 } as unknown as AtlasImage);
    const make = vi.fn(() => ({ style: {}, destroy: vi.fn() }) as unknown as TextureSource);
    const result = textures.load('a', files('a', 4), read, make);
    for (let i = 0; i < 8; i++) await frame({});
    expect(await result).toBe('missing');
    expect(make.mock.calls.length).toBeLessThan(2);
    expect(made).toEqual([]);
  });
});

describe('sheets that go up from bitmaps', () => {
  function bitmapWorld({ fails = false, strips = 1, cost = undefined as number | undefined } = {}) {
    const world = setup(cost === undefined ? {} : { cost });
    const closed: number[] = [],
      drawn: number[] = [],
      put: number[] = [];
    let n = 0;
    world.textures.bitmaps = {
      decode: async () => {
        if (fails) throw new Error('no');
        const id = ++n;
        return { id, close: () => closed.push(id) } as unknown as ImageBitmap;
      },
      upload: (bitmap: ImageBitmap) => {
        const id = (bitmap as unknown as { id: number }).id;
        let left = strips;
        return {
          step: () => {
            put.push(id);
            world.wait(LOAD_BUDGET_MS + 1);
            return --left === 0;
          },
          draw: () => {
            drawn.push(id);
            const source = { destroyed: false, updateMipmaps: () => {}, destroy: () => {} };
            levels.set(source as unknown as TextureSource, 0);
            return source as unknown as TextureSource;
          },
          destroy: () => {},
        };
      },
    } as unknown as BitmapSheets;
    return { ...world, closed, drawn, put };
  }

  it('go up a strip a frame, one sheet to the end before the next', async () => {
    const { frame, load, put, drawn } = bitmapWorld({ strips: 3 });
    void load('a', ['a-1']);
    void load('b', ['b-1']);
    for (let i = 0; i < 3; i++) await frame({ a: 0, b: 1 });
    expect([put, drawn]).toEqual([[1, 1], []]);
    for (let i = 0; i < 4; i++) await frame({ a: 0, b: 1 });
    expect([put, drawn]).toEqual([
      [1, 1, 1, 2, 2, 2],
      [1, 2],
    ]);
  });

  it('are given up between strips when their vehicle is gone', async () => {
    const { frame, load, put, drawn, closed, textures } = bitmapWorld({ strips: 3 });
    const pages = load('a', ['a-1']);
    for (let i = 0; i < 6; i++) await frame({ a: 0 });
    const source = ((await pages) as PageSource[])[0].source;
    textures.defer(source, () => source, false);
    for (let i = 0; i < 2; i++) await frame({ a: 0 });
    textures.drop('a');
    for (let i = 0; i < 3; i++) await frame({ a: 0 });
    expect(put.filter((id) => id === 2).length).toBeLessThan(3);
    expect(drawn).toEqual([1]);
    expect(closed).toEqual([1, 2]);
  });

  it('are drawn from the bitmap decoded ahead, which is closed once used', async () => {
    const { frame, load, closed, drawn, made } = bitmapWorld();
    void load('a', ['a-1']);
    await frame({ a: 0 });
    expect([drawn, closed]).toEqual([[], []]);
    await frame({ a: 0 });
    expect([drawn, closed, made]).toEqual([[1], [1], ['a-1']]);
  });

  it('close the bitmap of a sheet given up before its turn', async () => {
    const { frame, load, closed, drawn, textures } = bitmapWorld();
    const pages = load('a', ['a-1']);
    for (let i = 0; i < 3; i++) await frame({ a: 0 });
    const source = ((await pages) as PageSource[])[0].source;
    textures.defer(source, () => source, false);
    await frame({ a: 0 });
    textures.drop('a');
    await frame({ a: 0 });
    expect(drawn).toEqual([1]);
    expect(closed).toEqual([1, 2]);
  });

  it('go up from their image when a file does not decode', async () => {
    const { frame, load, drawn, made } = bitmapWorld({ fails: true });
    void load('a', ['a-1']);
    for (let i = 0; i < 3; i++) await frame({ a: 0 });
    expect([drawn, made]).toEqual([[], ['a-1']]);
  });

  it('are all drawn again after a new graphics context', async () => {
    const { frame, load, textures, drawn } = bitmapWorld();
    void load('a', ['a-1']);
    for (let i = 0; i < 3; i++) await frame({ a: 0 });
    textures.contextChange();
    for (let i = 0; i < 3; i++) await frame({ a: 0 });
    expect(drawn).toEqual([1, 2]);
  });
});

describe('what the loading screen waits for', () => {
  it('is pending until the trains are drawn and those in view are in', async () => {
    const { textures, frame, load } = setup();
    expect(textures.pendingInView()).toBe(true);
    void load('a', ['a-1']);
    void load('far', ['far-1']);
    await frame({ a: 0, far: 500 });
    expect(textures.pendingInView()).toBe(true);
    await frame({ a: 0, far: 500 });
    textures.registered('a');
    await frame({ a: 0, far: 500 });
    expect(textures.pendingInView()).toBe(false);
  });

  it('counts a vehicle until its frames are registered and it has been drawn', async () => {
    const { textures, frame, load } = setup();
    void load('a', ['a-1']);
    for (let i = 0; i < 4; i++) await frame({ a: 0 });
    expect(textures.pendingInView()).toBe(true);
    textures.registered('a');
    expect(textures.pendingInView()).toBe(true);
    await frame({ a: 0 });
    expect(textures.pendingInView()).toBe(false);
  });

  it('goes up from the images at once, without a bitmap or a budget', async () => {
    const { textures, frame, load, made } = setup();
    const decode = vi.fn();
    textures.bitmaps = { decode } as unknown as BitmapSheets;
    textures.hurry = true;
    void load('a', files('a', 30));
    await frame({ a: 0 });
    await frame({ a: 0 });
    expect(made).toHaveLength(30);
    expect(decode).not.toHaveBeenCalled();
  });
});

describe('sheets the graphics context took', () => {
  it('come back as loads do, those in view within a frame’s longer budget', async () => {
    const { textures, frame, load, made } = setup({ cost: APPLY_BUDGET_MS + 1 });
    void load('a', files('a', 8));
    for (let i = 0; i < 10; i++) await frame({ a: 0 });
    textures.contextChange();
    for (let i = 0; i < 4; i++) await frame({ a: 0 });
    expect(made).toHaveLength(16);
  });
});

describe('a sheet that cannot be drawn again', () => {
  /** A world whose making can be made to fail, its one vehicle out of view. */
  async function failing() {
    let fail = false;
    const it = setup();
    const read = async () => ({ image: {}, frames: {} }) as unknown as AtlasImage;
    const make = () => {
      if (fail) throw new Error('not drawn');
      return { style: {}, pixelWidth: 4096, pixelHeight: 4096, destroy() {} } as never;
    };
    const pages = it.textures.load('far', ['far-1'], read, make);
    for (let i = 0; i < 4; i++) await it.frame({ far: 500 });
    const source = ((await pages) as PageSource[])[0].source;
    const turn = async (at: number) => {
      it.textures.defer(source, () => source, false);
      for (let i = 0; i < 8; i++) await it.frame({ far: at });
    };
    return { ...it, turn, failNow: () => (fail = true) };
  }

  it('shows its old season rather than nothing, then and at later turns', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { textures, turn, failNow } = await failing();
    failNow();
    await turn(500);
    expect(warn).toHaveBeenCalledOnce();
    expect(textures.usable('far')).toBe(true);
    await turn(0);
    await turn(500);
    expect(textures.usable('far')).toBe(true);
    expect(textures.pendingInView()).toBe(false);
    warn.mockRestore();
  });
});

describe('a load that a turn overtakes', () => {
  it('makes again what it had made, so the vehicle appears in one season', async () => {
    const { textures, frame } = setup();
    let season = 'summer',
      release = () => {};
    const made: { file: string; season: string; gone: boolean }[] = [];
    const read = (file: string) =>
      new Promise<AtlasImage>((done) => {
        const picture = { image: {}, frames: {} } as unknown as AtlasImage;
        if (file === 'b-2') release = () => done(picture);
        else done(picture);
      });
    const make = (_: AtlasImage, file: string) => {
      const sheet = { file, season, gone: false };
      made.push(sheet);
      return {
        sheet,
        style: {},
        pixelWidth: 4096,
        pixelHeight: 4096,
        destroy: () => (sheet.gone = true),
      } as never;
    };
    const result = textures.load('b', ['b-1', 'b-2'], read, make);
    for (let i = 0; i < 4; i++) await frame({ b: 0 });
    season = 'winter';
    const first = made[0];
    // as `IronTone` offers it: the source the load's first sheet was made into
    const source = [
      ...(textures as unknown as { loads: Set<{ pages: { source: never }[] }> }).loads,
    ]
      .flatMap((l) => l.pages)
      .find(Boolean)!.source;
    textures.defer(source, () => source, false);
    release();
    for (let i = 0; i < 8; i++) await frame({ b: 0 });
    const pages = (await result) as unknown as { source: { sheet: (typeof made)[0] } }[];
    expect(first.gone).toBe(true);
    expect(pages.map((p) => [p.source.sheet.file, p.source.sheet.season])).toEqual([
      ['b-1', 'winter'],
      ['b-2', 'winter'],
    ]);
  });

  it('keeps a vehicle not yet drawn from the screen while a sheet of it is to be drawn', async () => {
    const { textures, frame, load } = setup();
    const pages = load('a', ['a-1', 'a-2']);
    for (let i = 0; i < 6; i++) await frame({ a: 0 });
    const [one] = (await pages) as PageSource[];
    textures.defer(one.source, () => one.source, false);
    expect(textures.usable('a')).toBe(false);
    for (let i = 0; i < 8; i++) await frame({ a: 0 });
    expect(textures.usable('a')).toBe(true);
    // one that has been drawn keeps its old season in view until the turn is made
    textures.see(0, 0, 0, 'a', true);
    textures.defer(one.source, () => one.source, false);
    expect(textures.usable('a')).toBe(true);
  });
});

describe('a sheet of a load made again for a turn', () => {
  it('is made from what was read, with nothing asked of the network', async () => {
    const { textures, frame } = setup();
    const asked: string[] = [];
    let online = true,
      release = () => {};
    const read = (file: string) =>
      new Promise<AtlasImage | string>((done) => {
        asked.push(file);
        const picture = { image: {}, frames: {} } as unknown as AtlasImage;
        if (file === 'b-2') release = () => done(picture);
        else done(online ? picture : 'offline');
      });
    const make = () => ({ style: {}, pixelWidth: 4096, pixelHeight: 4096, destroy() {} }) as never;
    const result = textures.load('b', ['b-1', 'b-2'], read, make);
    for (let i = 0; i < 4; i++) await frame({ b: 0 });
    const source = [
      ...(textures as unknown as { loads: Set<{ pages: { source: never }[] }> }).loads,
    ]
      .flatMap((l) => l.pages)
      .find(Boolean)!.source;
    online = false;
    textures.defer(source, () => source, false);
    release();
    for (let i = 0; i < 8; i++) await frame({ b: 0 });
    expect(await result).toHaveLength(2);
    expect(asked).toEqual(['b-1', 'b-2']);
  });
});

describe('what stands decoded', () => {
  it('is within 512 MiB, behind the loading screen too', () => {
    expect(DECODED_BYTES_IN_VIEW).toBeLessThanOrEqual(512 << 20);
    expect(DECODED_BYTES).toBeLessThan(DECODED_BYTES_IN_VIEW);
  });

  it('decodes nothing for what is in view behind the loading screen', async () => {
    const { textures, frame, load, hold } = setup();
    const decode = vi.fn(() => new Promise<ImageBitmap>(() => {}));
    textures.bitmaps = { decode } as unknown as BitmapSheets;
    textures.hurry = true;
    hold();
    void load('near', files('near', 20));
    await frame({ near: 0 });
    await frame({ near: 0 });
    expect(decode).not.toHaveBeenCalled();
  });
});

describe('a turn of the season', () => {
  /** A resident sheet as `IronTone` offers one to be drawn again. */
  function resident() {
    const target = { destroyed: false, pixelWidth: 1024, pixelHeight: 1024 } as TextureSource;
    const drawn = { destroy: vi.fn() } as unknown as TextureSource;
    levels.set(drawn, 0);
    return { target, drawn, draw: vi.fn(() => drawn) };
  }

  /** Two vehicles loaded, `a` in view and `far` out of it. */
  async function world(sheets?: Sheets) {
    const it = setup(sheets);
    const pages = [it.load('a', files('a', 2)), it.load('far', ['far-1'])];
    for (let i = 0; i < 8; i++) await it.frame({ a: 0, far: 500 });
    const sources: TextureSource[] = [];
    for (const p of pages) for (const q of (await p) as PageSource[]) sources.push(q.source);
    for (const stem of ['a', 'far']) it.textures.registered(stem);
    it.textures.see(0, 0, 0, 'a', true);
    it.textures.see(0, 0, 0, 'far', true);
    await it.frame({ a: 0, far: 500 });
    const hold = () =>
      (it.textures.bitmaps = {
        decode: () => new Promise(() => {}),
      } as unknown as BitmapSheets);
    const turn = (also: ReturnType<typeof resident>[] = []) => {
      for (const s of sources) it.textures.defer(s, () => s, false);
      for (const r of also) it.textures.defer(r.target, r.draw, false);
    };
    return { ...it, sources, turn, hold };
  }

  it('changes what is in view and the resident sheets in one frame', async () => {
    const { textures, frame, turn, made } = await world();
    const sheet = resident();
    turn([sheet]);
    const changed: number[] = [];
    for (let i = 0; i < 8; i++) {
      await frame({ a: 0, far: 500 });
      changed.push(levels.has(sheet.target) ? 1 : 0);
      // nothing has taken its place before the resident sheet has
      if (!levels.has(sheet.target)) expect(textures.pendingInView()).toBe(true);
    }
    expect(sheet.draw).toHaveBeenCalledWith(true);
    expect(changed.at(-1)).toBe(1);
    expect(sheet.drawn.destroy).toHaveBeenCalled();
    expect(textures.pendingInView()).toBe(false);
    expect(made.filter((f) => f.startsWith('a'))).toHaveLength(4);
  });

  it('keeps a vehicle out of view from the screen until its sheets are of the season', async () => {
    const { textures, frame, turn, made } = await world();
    turn();
    for (let i = 0; i < 3; i++) await frame({ a: 0, far: 500 });
    expect([textures.usable('a'), textures.usable('far')]).toEqual([true, false]);
    for (let i = 0; i < 6; i++) await frame({ a: 0, far: 500 });
    expect(textures.usable('far')).toBe(true);
    expect(made.filter((f) => f === 'far-1')).toHaveLength(2);
  });

  it('does not hide a vehicle in view that is not drawn in time', async () => {
    const { textures, frame, turn, hold, wait } = await world();
    const sheet = resident();
    hold();
    textures.defer(sheet.target, sheet.draw, false);
    turn();
    await frame({ a: 0, far: 500 });
    wait(TURN_WAIT_MS);
    await frame({ a: 0, far: 500 });
    await frame({ a: 0, far: 500 });
    expect([textures.usable('a'), textures.usable('far')]).toEqual([true, false]);
  });

  it('turns sheet by sheet where drawing them aside would not fit', async () => {
    const { textures, frame, turn } = await world();
    const big = resident();
    (big.target as { pixelWidth: number }).pixelWidth = 1 << 20;
    turn([big]);
    await frame({ a: 0, far: 500 });
    expect(big.draw).toHaveBeenCalledWith();
    expect([textures.usable('a'), textures.usable('far')]).toEqual([true, false]);
  });
});

describe('the view the sheets go by', () => {
  it('takes a jump of the camera for no pan to look ahead of', async () => {
    const { textures, frame } = setup();
    const inView = async (x: number) => {
      await frame({}, x);
      // just past the margin ahead of the camera
      return textures.see(
        (x + 400 + VIEW_MARGIN + 100) / 64,
        -(x + 400 + VIEW_MARGIN + 100) / 64,
        0,
        null,
      );
    };
    await frame({}, 0);
    expect(await inView(5000)).toBe(false);
    expect(await inView(5200)).toBe(true);
  });
});

describe('the vehicle sheets on the card', () => {
  /** A vehicle's one sheet, loaded in view and whole on the card. */
  async function loaded(sheets?: Sheets) {
    const world = setup(sheets);
    const pages = world.load('a', ['a-1']);
    for (let i = 0; i < 3; i++) await world.frame({ a: 0 });
    return { ...world, source: ((await pages) as PageSource[])[0].source, pages };
  }
  /** A frame with the camera gone away, at which a sheet over the budget is cut. */
  async function leave({ frame }: Awaited<ReturnType<typeof loaded>>) {
    await frame({ a: 0 }, 5000);
    await frame({ a: 0 }, 5000);
  }

  it('are cut when they leave a view over the budget, and made again when back', async () => {
    const world = await loaded(),
      { made, frame, source } = world;
    expect(levels.get(source)).toBe(0);
    await leave(world);
    expect(levels.get(source)).toBe(STANDIN_LEVEL);
    for (let i = 0; i < 3; i++) await frame({ a: 0 });
    expect(levels.get(source)).toBe(0);
    expect(made).toEqual(['a-1', 'a-1']);
  });

  it('stay fine out of view while there is room, the longest unused going first', async () => {
    const whole = sheetBytes(4096, 4096, 0);
    const { frame, load } = setup({ budget: whole * 2.5 });
    const all = [load('a', ['a-1']), load('b', ['b-1']), load('c', ['c-1'])];
    const where = async (x: number) => {
      for (let i = 0; i < 4; i++) await frame({ a: 0, b: 100, c: 200 }, x);
    };
    // each in view in turn: tile t lies at world x = 64 t
    await where(0);
    await where(6400);
    const of = async (i: number) => levels.get(((await all[i]) as PageSource[])[0].source);
    expect([await of(0), await of(1)]).toEqual([0, 0]);
    await where(12800);
    expect([await of(0), await of(1), await of(2)]).toEqual([STANDIN_LEVEL, 0, 0]);
  });

  it('are not made again for a view that has gone by the time they are prepared', async () => {
    const world = await loaded(),
      { made, frame, source } = world;
    await leave(world);
    await frame({ a: 0 });
    await frame({ a: 0 }, 5000);
    await frame({ a: 0 }, 5000);
    expect(made).toEqual(['a-1']);
    expect(levels.get(source)).toBe(STANDIN_LEVEL);
  });

  it('are left alone when their vehicle is released while they are prepared', async () => {
    for (const release of ['drop', 'destroy'] as const) {
      levels.clear();
      const world = await loaded(),
        { textures, made, frame, source } = world;
      await leave(world);
      await frame({ a: 0 });
      if (release === 'drop') textures.drop('a');
      else source.destroy();
      for (let i = 0; i < 3; i++) await frame({ a: 0 });
      expect(made, release).toEqual(['a-1']);
    }
  });

  it('are drawn once, in the new season, when it turns while they are prepared', async () => {
    const { textures, made, frame, source } = await loaded();
    textures.defer(source, () => source, false);
    await frame({ a: 0 });
    textures.defer(source, () => source, false);
    for (let i = 0; i < 4; i++) await frame({ a: 0 });
    expect(made).toEqual(['a-1', 'a-1']);
    expect(textures.usable('a')).toBe(true);
  });

  it('keep a blended sheet in view at a level that divides its size', async () => {
    for (const [height, level] of [
      [4096, 1],
      [31, 0],
    ]) {
      levels.clear();
      const { frame, load } = setup({ filter: 'linear', height });
      const pages = load('a', ['a-1']);
      for (let i = 0; i < 3; i++) await frame({ a: 0 }, 0, 0.5);
      expect(levelsOf(await pages)).toEqual([level]);
    }
  });
});
