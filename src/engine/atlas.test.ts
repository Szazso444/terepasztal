import { TextureSource } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { AtlasRegistry, type AtlasImage } from './atlas';
import { AtlasCache, type AtlasCodec, type AtlasStore, type CachedAtlas } from './atlasCache';

// How a group's file pair can come back from the server. `ok` is a good pair; every other way
// leaves the group to its generator.
const WAYS = {
  ok: 'a good json and png',
  missing: 'json answers 404',
  html: 'json comes back as the html page',
  network: 'json fetch rejects',
  garbled: 'json does not parse',
  resolution: 'json resolution outside 1 to 8',
  noframes: 'json has no frames',
  arrayframes: 'json frames is an array',
  nullframe: 'json has a frame that is null',
  sizeless: 'json has a frame with no size',
  png: 'png fails to load',
} as const;
type Way = keyof typeof WAYS;

/** The way each group's files come back in the current test, by group name. */
let served = new Map<string, Way>();
/** Groups whose good file is partial: it carries `<group>/a` (colliding) and `<group>/file`. */
let partial = new Set<string>();
/** Every url fetched or set as an image source in the current test, in order. */
let requested: string[] = [];

/** The group a request is for, whatever base path it was made under. */
function groupOf(path: string, ext: 'json' | 'png') {
  requested.push(path);
  return new RegExp(`^(?:.*/)?assets/([^/]+)\\.${ext}$`).exec(path)![1];
}

function respond(path: string): Promise<Response> {
  const ext = path.endsWith('.png') ? 'png' : 'json';
  const name = groupOf(path, ext);
  const way = served.get(name) ?? 'missing';
  if (ext !== 'json') throw new Error(`fetch is for the json only: ${path}`);
  const json = (body: string) =>
    new Response(body, { headers: { 'content-type': 'application/json' } });
  const frames = { [`${name}/a`]: { x: 0, y: 0, w: 2, h: 2, ax: 1, ay: 2 } };
  switch (way) {
    case 'missing':
      return Promise.resolve(new Response('', { status: 404 }));
    case 'html':
      return Promise.resolve(
        new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }),
      );
    case 'network':
      return Promise.reject(new TypeError('Failed to fetch'));
    case 'garbled':
      return Promise.resolve(json('{"frames":'));
    case 'resolution':
      return Promise.resolve(json(JSON.stringify({ frames, resolution: 12 })));
    case 'noframes':
      return Promise.resolve(json(JSON.stringify({ partial: true, resolution: 4 })));
    case 'arrayframes':
      return Promise.resolve(json(JSON.stringify({ frames: [frames[`${name}/a`]] })));
    case 'nullframe':
      return Promise.resolve(json(JSON.stringify({ frames: { ...frames, [`${name}/b`]: null } })));
    case 'sizeless':
      return Promise.resolve(
        json(
          JSON.stringify({ frames: { [`${name}/a`]: { x: 0, y: 0, w: 0, h: 2, ax: 0, ay: 2 } } }),
        ),
      );
    default:
      return Promise.resolve(
        json(
          JSON.stringify(
            partial.has(name)
              ? {
                  frames: { ...frames, [`${name}/file`]: { x: 2, y: 0, w: 3, h: 3, ax: 1, ay: 3 } },
                  partial: true,
                }
              : { frames },
          ),
        ),
      );
  }
}

/** An image element that loads the next tick, or fails for a group served with a bad png. */
class StubImage {
  width = 2;
  height = 2;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(path: string) {
    const name = groupOf(path, 'png');
    setTimeout(() => (served.get(name) === 'png' ? this.onerror : this.onload)?.());
  }
}

/** A one-frame procedural atlas whose frame is named for the group. */
function generator(name: string) {
  return (): AtlasImage => ({
    image: { width: 1, height: 1 } as HTMLCanvasElement,
    frames: { [`${name}/a`]: { x: 0, y: 0, w: 1, h: 1, ax: 0, ay: 1 } },
  });
}

let warn: MockInstance<typeof console.warn>;
beforeEach(() => {
  served = new Map();
  partial = new Set();
  requested = [];
  vi.stubGlobal('fetch', (path: string) => respond(path));
  vi.stubGlobal('Image', StubImage);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('AtlasRegistry', () => {
  it('warns once for a shipped group that falls back, and never for a group with no file', async () => {
    // every way a file can come back, for a group that ships one and for one that does not
    const groups: { name: string; generate: () => AtlasImage }[] = [];
    const shipped = new Set<string>();
    for (const way of Object.keys(WAYS) as Way[])
      for (const ships of [true, false]) {
        const name = `${ships ? 'shipped' : 'unshipped'}-${way}`;
        served.set(name, way);
        if (ships) shipped.add(name);
        groups.push({ name, generate: generator(name) });
      }
    const atlas = new AtlasRegistry(shipped);
    await atlas.load(groups);
    // a second load of the same groups is still once per group
    await atlas.load(groups);

    const warned = warn.mock.calls.map((args) => String(args[0]));
    const expected = groups
      .map((g) => g.name)
      .filter((name) => shipped.has(name) && served.get(name) !== 'ok');
    expect(warned).toHaveLength(expected.length);
    for (const name of expected)
      expect(warned.filter((line) => line.startsWith(`Atlas: ${name} `))).toHaveLength(1);
    for (const g of groups) {
      expect(atlas.groupOrigin.get(g.name)).toBe(
        served.get(g.name) === 'ok' ? 'png' : 'procedural',
      );
      // a skipped file leaves none of its frames behind: only the generator's one frame is there
      expect(atlas.keys(`${g.name}/`)).toEqual([`${g.name}/a`]);
    }
  });

  it('names the file and what went wrong with it', async () => {
    served.set('terrain', 'html');
    served.set('props', 'png');
    served.set('icons', 'missing');
    const atlas = new AtlasRegistry(new Set(['terrain', 'props', 'icons']));
    await atlas.load(
      ['terrain', 'props', 'icons'].map((n) => ({ name: n, generate: generator(n) })),
    );
    expect(warn.mock.calls.map((args) => String(args[0])).sort()).toEqual([
      'Atlas: icons falls back to procedural art: /assets/icons.json answered 404',
      'Atlas: props falls back to procedural art: /assets/props.png did not load as an image',
      'Atlas: terrain falls back to procedural art: /assets/terrain.json came as text/html',
    ]);
  });

  it('skips a file that breaks the frame contract and still loads every other group', async () => {
    const bad = { props: 'noframes', icons: 'arrayframes', people: 'nullframe', fx: 'sizeless' };
    served.set('terrain', 'ok');
    for (const [name, way] of Object.entries(bad)) served.set(name, way as Way);
    const names = ['terrain', ...Object.keys(bad), 'track'];
    const atlas = new AtlasRegistry(new Set(names));
    await atlas.load(names.map((n) => ({ name: n, generate: generator(n) })));

    expect(atlas.groupOrigin.get('terrain')).toBe('png');
    for (const name of names) {
      if (name !== 'terrain') expect(atlas.groupOrigin.get(name)).toBe('procedural');
      expect(atlas.keys(`${name}/`)).toEqual([`${name}/a`]);
    }
    expect(warn.mock.calls.map((args) => String(args[0])).sort()).toEqual([
      'Atlas: fx falls back to procedural art: /assets/fx.json frame fx/a needs finite x, y, ax, ay and positive w, h',
      'Atlas: icons falls back to procedural art: /assets/icons.json has no frames object',
      'Atlas: people falls back to procedural art: /assets/people.json frame people/b needs finite x, y, ax, ay and positive w, h',
      'Atlas: props falls back to procedural art: /assets/props.json has no frames object',
      'Atlas: track falls back to procedural art: /assets/track.json answered 404',
    ]);
  });

  it('hands each file it takes to the tone, by name, and draws from what that returns', async () => {
    served.set('terrain', 'ok');
    const atlas = new AtlasRegistry(new Set());
    const asked: string[] = [];
    const toned = new TextureSource({ width: 2, height: 2 });
    atlas.tone = (page) => {
      asked.push(page);
      return toned;
    };
    await atlas.load(['terrain', 'icons'].map((n) => ({ name: n, generate: generator(n) })));
    // the generated group is not a file: it has the tone it was drawn with
    expect(asked).toEqual(['terrain']);
    const fromFile = atlas.keys('terrain/').filter((k) => atlas.painted(k));
    expect(fromFile.length).toBeGreaterThan(0);
    for (const key of fromFile) expect(atlas.get(key).texture.source).toBe(toned);
    expect(atlas.get('icons/a').texture.source).not.toBe(toned);
  });

  it('fetches the files under the base path the build is served from', async () => {
    served.set('terrain', 'ok');
    const groups = ['terrain', 'icons'].map((n) => ({ name: n, generate: generator(n) }));

    // a build served under a sub-path, which also names the file it warns about by that path
    await new AtlasRegistry(new Set(['icons']), '/terepasztal/').load(groups);
    expect(requested.sort()).toEqual([
      '/terepasztal/assets/icons.json',
      '/terepasztal/assets/terrain.json',
      '/terepasztal/assets/terrain.png',
    ]);
    expect(warn.mock.calls.map((args) => String(args[0]))).toEqual([
      'Atlas: icons falls back to procedural art: /terepasztal/assets/icons.json answered 404',
    ]);

    // a relative base, for a build that is opened from wherever it was copied to
    requested = [];
    await new AtlasRegistry(new Set(), './').load(groups);
    expect(requested.sort()).toEqual([
      './assets/icons.json',
      './assets/terrain.json',
      './assets/terrain.png',
    ]);

    // the default is the build's own base, '/' here as in a root deploy: the requests are unchanged
    requested = [];
    expect(import.meta.env.BASE_URL).toBe('/');
    await new AtlasRegistry(new Set()).load(groups);
    expect(requested.sort()).toEqual([
      '/assets/icons.json',
      '/assets/terrain.json',
      '/assets/terrain.png',
    ]);
  });

  it('reports each group as it settles, file or generator, counting up to all of them', async () => {
    // every way a file can come back: some settle at once, a png a tick later
    const names = (Object.keys(WAYS) as Way[]).map((way) => {
      served.set(`g-${way}`, way);
      return `g-${way}`;
    });
    const atlas = new AtlasRegistry(new Set(names));
    const heard: { settled: number; total: number; loaded: number }[] = [];
    await atlas.load(
      names.map((n) => ({ name: n, generate: generator(n) })),
      (settled, total) => heard.push({ settled, total, loaded: atlas.groupOrigin.size }),
    );
    // once per group, counting up to all of them
    expect(heard.map((h) => [h.settled, h.total])).toEqual(
      names.map((_, i) => [i + 1, names.length]),
    );
    // a group is counted once it is in the registry, and as it settles rather than all at the end
    for (const h of heard) expect(h.loaded).toBeGreaterThanOrEqual(h.settled);
    expect(heard[0].loaded).toBeLessThan(names.length);
  });
});

/** A store in a map, which counts what it was asked. */
function memoryStore() {
  const records = new Map<string, CachedAtlas>();
  const store: AtlasStore & { records: Map<string, CachedAtlas>; puts: number } = {
    records,
    puts: 0,
    get: (group) => Promise.resolve(records.get(group)),
    put: (group, record) => {
      store.puts++;
      records.set(group, record);
      return Promise.resolve();
    },
  };
  return store;
}

/** A picture stands for itself in JSON: its size and the group that drew it. */
const jsonCodec: AtlasCodec = {
  encode: (image) => Promise.resolve(new Blob([JSON.stringify(image)])),
  decode: async (png) => JSON.parse(await png.text()) as HTMLCanvasElement,
};

/** A generator of two frames that counts its runs; `<name>/a` collides with a partial file. */
function countedGenerator(name: string) {
  const generate = vi.fn((): AtlasImage => ({
    image: { width: 8, height: 4, drawnBy: name } as unknown as HTMLCanvasElement,
    frames: {
      [`${name}/a`]: { x: 0, y: 0, w: 1, h: 1, ax: 0, ay: 1 },
      [`${name}/gen`]: { x: 1, y: 0, w: 5, h: 4, ax: 2.5, ay: 4 },
    },
  }));
  return { name, generate };
}

/** Every frame of a registry as key, world size, anchor and texture rectangle: what the game reads. */
function frameTable(atlas: AtlasRegistry) {
  return Object.fromEntries(
    atlas.keys('').map((k) => {
      const f = atlas.get(k);
      const t = f.texture.frame;
      return [k, [f.w, f.h, f.anchorX, f.anchorY, t.x, t.y, t.width, t.height].join(',')];
    }),
  );
}

describe('a group drawn when first wanted', () => {
  const group = (name: string) => ({ name, generate: vi.fn(generator(name)) });

  it('is drawn once, however often it is wanted, and its frames are in when it says so', async () => {
    const atlas = new AtlasRegistry(new Set(), '/');
    const late = group('track-main-degraded');
    const ready = vi.fn();
    const first = atlas.drawLate(late, ready);
    atlas.drawLate(late, ready);
    expect(atlas.has('track-main-degraded/a')).toBe(false);
    await first;
    await atlas.drawLate(late, ready);
    expect(late.generate).toHaveBeenCalledTimes(1);
    expect(ready).toHaveBeenCalledTimes(1);
    expect(atlas.has('track-main-degraded/a')).toBe(true);
    expect(atlas.framesVersion).toBeGreaterThan(0);
  });

  it('goes to the GPU before it is called ready, and the next waits for that', async () => {
    const atlas = new AtlasRegistry(new Set(), '/');
    const order: string[] = [];
    atlas.upload = async (source) => {
      order.push(`up ${(source.resource as { width: number }).width}`);
    };
    const wide = {
      name: 'wide',
      generate: () => {
        order.push('wide drawn');
        return { ...generator('wide')(), image: { width: 7, height: 1 } as HTMLCanvasElement };
      },
    };
    atlas.drawLate(wide, () => order.push('wide ready'));
    await atlas.drawLate(group('next'), () => order.push('next ready'));
    expect(order).toEqual(['wide drawn', 'up 7', 'wide ready', 'up 1', 'next ready']);
  });

  it('draws one at a time, in the order they were wanted', async () => {
    const atlas = new AtlasRegistry(new Set(), '/');
    const order: string[] = [];
    let finishFirst = () => {};
    const slow = {
      name: 'slow',
      generate: () =>
        new Promise<AtlasImage>((done) => {
          order.push('slow starts');
          finishFirst = () => {
            order.push('slow ends');
            done(generator('slow')());
          };
        }),
    };
    const quick = {
      name: 'quick',
      generate: () => {
        order.push('quick');
        return generator('quick')();
      },
    };
    atlas.drawLate(slow, () => {});
    const both = atlas.drawLate(quick, () => {});
    await vi.waitFor(() => expect(order).toEqual(['slow starts']));
    finishFirst();
    await both;
    expect(order).toEqual(['slow starts', 'slow ends', 'quick']);
  });

  it('lets a group asked for as first pass those that wait, but not the one under way', async () => {
    const atlas = new AtlasRegistry(new Set(), '/');
    const order: string[] = [];
    const ask = (name: string, first = false) =>
      atlas.drawLate(group(name), () => order.push(name), { first });
    ask('under way');
    // its turn has begun by the time the others are wanted
    await Promise.resolve();
    ask('worn 1');
    ask('worn 2');
    ask('joined 1', true);
    await ask('joined 2', true);
    await ask('last');
    expect(order).toEqual(['under way', 'joined 1', 'joined 2', 'worn 1', 'worn 2', 'last']);
  });

  it('goes quiet when its generator fails, and the next group is still drawn', async () => {
    const atlas = new AtlasRegistry(new Set(), '/');
    const broken = {
      name: 'broken',
      generate: vi.fn(() => {
        throw new Error('no paint');
      }),
    };
    const ready = vi.fn();
    atlas.drawLate(broken, ready);
    await atlas.drawLate(group('next'), ready);
    await atlas.drawLate(broken, ready);
    expect(broken.generate).toHaveBeenCalledTimes(1);
    expect(ready).toHaveBeenCalledTimes(1);
    expect(atlas.has('next/a')).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('broken'));
  });
});

describe('AtlasRegistry with a cache', () => {
  /** procedural, a partial file over its generator, a full file, a broken shipped file */
  function setUp() {
    served.set('props', 'ok');
    partial.add('props');
    served.set('terrain', 'ok');
    served.set('icons', 'garbled');
    return ['track', 'props', 'terrain', 'icons'].map(countedGenerator);
  }
  const shipped = new Set(['props', 'terrain', 'icons']);
  const runs = (groups: ReturnType<typeof setUp>) =>
    Object.fromEntries(groups.map((g) => [g.name, g.generate.mock.calls.length]));
  const cacheIn = (store: AtlasStore, version: string) =>
    new AtlasCache(Promise.resolve(store), version, jsonCodec);
  /** One boot: a fresh registry over the cache, loaded, its writes settled. */
  async function boot(groups: ReturnType<typeof setUp>, cache: AtlasCache | null) {
    const atlas = new AtlasRegistry(shipped, '/', cache);
    await atlas.load(groups);
    await atlas.cacheWrites;
    return atlas;
  }

  it('generates on the first boot, stores what it generated, and reads it back on the second', async () => {
    const groups = setUp();
    const store = memoryStore();

    const first = await boot(groups, cacheIn(store, 'v1'));
    // the full file's group never runs its generator and is never stored
    expect(runs(groups)).toEqual({ track: 1, props: 1, terrain: 0, icons: 1 });
    expect(Object.fromEntries(first.generatedFrom)).toEqual({
      track: 'generator',
      props: 'generator',
      icons: 'generator',
    });
    expect([...store.records.keys()].sort()).toEqual(['icons', 'props', 'track']);
    for (const r of store.records.values()) expect(r.version).toBe('v1');

    const second = await boot(groups, cacheIn(store, 'v1'));
    // no generator ran again and nothing was rewritten
    expect(runs(groups)).toEqual({ track: 1, props: 1, terrain: 0, icons: 1 });
    expect(store.puts).toBe(3);
    expect(Object.fromEntries(second.generatedFrom)).toEqual({
      track: 'cache',
      props: 'cache',
      icons: 'cache',
    });
    // every frame key, size, anchor and texture rectangle as the first boot had them
    expect(frameTable(second)).toEqual(frameTable(first));
    expect(Object.keys(frameTable(second))).toHaveLength(8);
    expect(Object.fromEntries(second.groupOrigin)).toEqual(Object.fromEntries(first.groupOrigin));
    expect(second.groupOrigin.get('props')).toBe('png+procedural');
    // the cached picture is the one the generator drew
    expect(second.get('track/gen').image).toEqual({ width: 8, height: 4, drawnBy: 'track' });
  });

  it('keeps a group drawn late for the next boot, as it keeps those of the load', async () => {
    const store = memoryStore();
    const late = countedGenerator('track-main-degraded');
    const first = new AtlasRegistry(shipped, '/', cacheIn(store, 'v1'));
    await first.drawLate(late, () => {});
    await first.cacheWrites;
    expect([...store.records.keys()]).toEqual(['track-main-degraded']);
    const second = new AtlasRegistry(shipped, '/', cacheIn(store, 'v1'));
    await second.drawLate(late, () => {});
    expect(late.generate).toHaveBeenCalledTimes(1);
    expect(second.generatedFrom.get('track-main-degraded')).toBe('cache');
  });

  it('keeps nothing of a group drawn late that failed', async () => {
    const store = memoryStore();
    const atlas = new AtlasRegistry(shipped, '/', cacheIn(store, 'v1'));
    const broken = {
      name: 'track-main-degraded',
      generate: () => Promise.reject(new Error('no paint')),
    };
    await atlas.drawLate(broken, () => {});
    await atlas.cacheWrites;
    expect(store.records.size).toBe(0);
    expect(atlas.keys('track-main-degraded')).toEqual([]);
  });

  it('lets a partial file win over cached frames as it does over generated ones', async () => {
    const groups = setUp();
    const store = memoryStore();
    for (const from of ['generator', 'cache']) {
      const atlas = await boot(groups, cacheIn(store, 'v1'));
      expect(atlas.generatedFrom.get('props')).toBe(from);
      // the file's 2x2 frame over the generator's 1x1, the file's own frame, the generator's other
      expect(atlas.get('props/a').w).toBe(2);
      expect(atlas.get('props/file').w).toBe(3);
      expect(atlas.get('props/gen').w).toBe(5);
      expect(atlas.images.get('props')).toBeInstanceOf(StubImage);
    }
  });

  it('generates again after a content-version change, and stores the new version', async () => {
    const groups = setUp();
    const store = memoryStore();
    await boot(groups, cacheIn(store, 'v1'));
    await boot(groups, cacheIn(store, 'v1'));
    expect(runs(groups)).toEqual({ track: 1, props: 1, terrain: 0, icons: 1 });

    const changed = await boot(groups, cacheIn(store, 'v2'));
    expect(runs(groups)).toEqual({ track: 2, props: 2, terrain: 0, icons: 2 });
    expect([...changed.generatedFrom.values()]).toEqual(['generator', 'generator', 'generator']);
    for (const r of store.records.values()) expect(r.version).toBe('v2');

    // and the boot after that reads the new version
    const after = await boot(groups, cacheIn(store, 'v2'));
    expect(runs(groups)).toEqual({ track: 2, props: 2, terrain: 0, icons: 2 });
    expect([...after.generatedFrom.values()]).toEqual(['cache', 'cache', 'cache']);
  });

  it('boots exactly as without a cache when the cache cannot be had or keeps failing', async () => {
    const plain = await boot(setUp(), null);
    const failing: [string, () => Promise<AtlasCache>][] = [
      ['no IndexedDB', async () => new AtlasCache(Promise.resolve(null), 'v1', jsonCodec)],
      [
        'IndexedDB fails to open',
        async () => new AtlasCache(Promise.reject(new Error('blocked')), 'v1', jsonCodec),
      ],
      [
        'every read and write fails',
        async () =>
          new AtlasCache(
            Promise.resolve({
              get: () => Promise.reject(new Error('read')),
              put: () => Promise.reject(new Error('write')),
            }),
            'v1',
            jsonCodec,
          ),
      ],
      [
        'a stored picture does not decode and a new one does not encode',
        async () => {
          const store = memoryStore();
          await cacheIn(store, 'v1').write('track', countedGenerator('track').generate());
          return new AtlasCache(Promise.resolve(store), 'v1', {
            encode: () => Promise.reject(new Error('toBlob')),
            decode: () => Promise.reject(new Error('decode')),
          });
        },
      ],
    ];
    for (const [why, cache] of failing) {
      const groups = setUp();
      const atlas = new AtlasRegistry(shipped, '/', await cache());
      await atlas.load(groups);
      await expect(atlas.cacheWrites, why).resolves.toBeUndefined();
      expect(runs(groups), why).toEqual({ track: 1, props: 1, terrain: 0, icons: 1 });
      expect(frameTable(atlas), why).toEqual(frameTable(plain));
      expect([...atlas.generatedFrom.values()], why).toEqual([
        'generator',
        'generator',
        'generator',
      ]);
    }
  });

  it('without a cache generates every load and stores nothing', async () => {
    const groups = setUp();
    const atlas = new AtlasRegistry(shipped, '/');
    await atlas.load(groups);
    await atlas.load(groups);
    await atlas.cacheWrites;
    expect(runs(groups)).toEqual({ track: 2, props: 2, terrain: 0, icons: 2 });
  });
});

describe('pictures read texel by texel', () => {
  it('are so only where a pixel holds whole texels of them, and no other picture is', () => {
    const atlas = new AtlasRegistry(),
      page = (exact: boolean, key: string) => ({
        image: { width: 8, height: 8 } as HTMLCanvasElement,
        frames: { [key]: { x: 0, y: 0, w: 4, h: 4, ax: 0, ay: 0 } },
        resolution: 4,
        exact,
      });
    atlas['register'](page(true, 'own/a'));
    atlas['register'](page(false, 'own/b'));
    const mode = (key: string) => atlas.get(key).texture.source.scaleMode;
    for (const [scale, want] of [
      [0.5, 'linear'],
      [1, 'nearest'],
      [1.5, 'linear'],
      [2, 'nearest'],
      [3, 'linear'],
      [4, 'nearest'],
      [2.01, 'linear'],
    ] as const) {
      atlas.sharpen(scale);
      expect(mode('own/a'), String(scale)).toBe(want);
      expect(mode('own/b')).toBe('linear');
    }
  });
});
