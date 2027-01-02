import { Container, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import atlasFile from '../../../public/assets/land_swamp.json';
import type { AtlasRegistry } from '../../engine/atlas';
import { SEASONS } from '../../sim/weather';
import { generateMap } from '../../world/mapgen';
import { Biome, Terrain, climateAtIndex } from '../../world/tiles';
import { Material } from '../landscapeModel';
import { swells, type Spot } from './ground';
import { MarshAir, MOST, flightOf, mistOf, poolOn, type MarshNow } from './marshAir';
import { placesFor } from './places';
import { swamp } from './swamp';
import { marshPicture, wellsOf, wetAt } from './wells';

const spot = (wx: number, wy: number, more: Partial<Spot> = {}): Spot => ({
  seed: 5,
  wx,
  wy,
  ...swells(wx, wy),
  ...{ hid: 0, root: 0, step: 0, frost: 0, shore: 0, grove: 0, well: 0 },
  ...{ sand: 0, wood: 0, cold: 0, marsh: 1, stone: 0, water: 0, grass: 0, mesa: 0 },
  ...{ calm: 1, slope: 0, shore: 0, grove: 0, well: 0 },
  ...{ trod: 0, crown: 0, high: 0, glade: 0, shed: 0, hid: 0 },
  ...more,
});
const STILL: number[] = [Material.River, Material.Ice];
const water = (season: (typeof SEASONS)[number]) =>
  swamp(season).layers.find((l) => STILL.includes(l.surface))!;

describe('the marsh', () => {
  it('is water and hummocks, and no water is farther than a tile or so from a hummock', () => {
    for (const season of SEASONS) {
      const { lies } = water(season),
        n = 200,
        step = 0.25,
        dry: boolean[] = [];
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) dry.push(lies!(spot(x * step, y * step)) <= 0);
      const share = 1 - dry.filter(Boolean).length / dry.length;
      expect(share, season).toBeGreaterThan(0.2);
      expect(share, season).toBeLessThan(0.78);
      // the widest open place, by the distance from its middle to the nearest land, in tiles
      const r = 1.5 / step;
      for (let y = r; y < n - r; y++)
        for (let x = r; x < n - r; x++) {
          if (dry[y * n + x]) continue;
          let near = false;
          for (let b = -r; b <= r && !near; b++)
            for (let a = -r; a <= r && !near; a++)
              near = a * a + b * b <= r * r && dry[(y + b) * n + x + a];
          expect(near, `${season} ${x * step},${y * step}`).toBe(true);
        }
    }
  });

  it('keeps its water off real water, off the edge of a level and out of the next country', () => {
    for (const season of SEASONS)
      for (let k = 0; k < 900; k++) {
        const at = [(k % 30) * 1.7, Math.floor(k / 30) * 1.3] as const,
          { lies } = water(season);
        expect(lies!(spot(...at, { calm: 0.6 }))).toBeLessThan(0);
        expect(lies!(spot(...at, { shore: 0.5 }))).toBeLessThan(0);
        expect(lies!(spot(...at, { marsh: 0.2 }))).toBeLessThan(0);
      }
  });

  it('has water darker than any lake and never blue, and snow of its own in winter only', () => {
    for (const season of SEASONS) {
      expect(!!swamp(season).snow).toBe(season === 'winter');
      if (season === 'winter') continue;
      const { tone, deep } = water(season);
      for (const [r, g, b] of [tone, deep!]) {
        expect(Math.max(r, g, b)).toBeLessThan(70);
        expect(b - g).toBeLessThan(8);
      }
    }
  });
});

describe('what stands in the marsh', () => {
  it('has nothing tall just before a track', () => {
    const map = generateMap(4242, { w: 128, h: 128 }),
      none = { paved: () => false, deck: () => false },
      tall = /land_swamp\/(hut|alder|cypress|deadtree|willow|nest)/;
    let open = 0;
    for (let y = 1; y < map.h; y++)
      for (let x = 1; x < map.w; x++) {
        const count = (occupied: (a: number, b: number) => boolean) =>
          placesFor(map, x, y, { ...none, occupied }).filter((p) => !p.shadow && tall.test(p.id))
            .length;
        open += count(() => false);
        expect(count((a, b) => a === x && b === y - 1)).toBe(0);
        expect(count((a, b) => a === x - 1 && b === y)).toBe(0);
        // and none that reaches over it from a tile further on, but a bush
        expect(
          placesFor(map, x, y, {
            ...none,
            occupied: (a, b) => a === x - 1 && b === y - 2,
          }).filter((p) => !p.shadow && /land_swamp.(hut|alder|cypress|deadtree)/.test(p.id)),
        ).toEqual([]);
      }
    expect(open).toBeGreaterThan(10);
  });
});

describe('what moves in the marsh', () => {
  const map = generateMap(4242, { w: 128, h: 128 }),
    at = (x: number, y: number) => ({ x: (x - y) * 32, y: (x + y) * 16 }),
    atlas = {
      has: () => true,
      get: () => ({ texture: Texture.EMPTY, anchorX: 0.5, anchorY: 0.5, w: 60, h: 60 }),
    } as unknown as AtlasRegistry,
    all = { x: -5000, y: 0, w: 10000, h: 5000 },
    now = (more: Partial<MarshNow> = {}): MarshNow => ({
      ...{ hour: 12, night: 0, rain: 0, season: 'summer' },
      wind: { dir: { x: 1, y: 0 }, strength: 0.2 },
      ...more,
    });
  const air = (clear: () => boolean) => {
    const layers = [new Container(), new Container(), new Container()],
      [objects, ground, lights] = layers,
      of = new MarshAir({ atlas, map, objects, ground, lights, surface: at, clear });
    const run = (n: MarshNow, near = true) => {
      for (let k = 0; k < 40; k++) of.update(0.25, near, all, n);
      return layers.map((l) => l.children.filter((s) => s.visible && s.alpha > 0.02).length);
    };
    return { run, count: () => layers.reduce((sum, l) => sum + l.children.length, 0) };
  };

  it('finds pools on open marsh only, none beside real water', () => {
    let pools = 0;
    for (let y = 0; y < map.h; y++)
      for (let x = 0; x < map.w; x++) {
        if (!poolOn(map, x, y)) continue;
        pools++;
        const i = y * map.w + x;
        expect(climateAtIndex(map, i)).toBe(Biome.Swamp);
        for (const j of [i, i - 1, i + 1, i - map.w, i + map.w])
          expect(map.terrain[j]).not.toBe(Terrain.Water);
      }
    expect(pools).toBeGreaterThan(5);
  });

  it('has lights at night only, mist in the morning, and nothing where something is built or far off', () => {
    const a = air(() => true);
    expect(a.run(now())[2]).toBe(0);
    expect(a.run(now({ hour: 0, night: 1 }))[2]).toBeGreaterThan(2);
    expect(a.run(now({ hour: 0, night: 1 }), false)).toEqual([0, 0, 0]);
    expect(a.count()).toBeLessThanOrEqual(
      MOST.mist * 2 +
        MOST.rings * 3 +
        MOST.flies * 2 +
        MOST.wisps * 3 +
        MOST.lamps * 3 +
        MOST.glints,
    );
    expect(air(() => false).run(now({ hour: 0, night: 1 }))).toEqual([0, 0, 0]);
    for (const season of SEASONS) {
      expect(mistOf(7, season)).toBeGreaterThan(0.9);
      expect(mistOf(13, season)).toBe(0);
    }
  });

  it('keeps a dragonfly by its pool, without a jump', () => {
    for (const lot of [0.1, 0.5, 0.9]) {
      let last = flightOf(lot, 0);
      for (let t = 0.02; t < 40; t += 0.02) {
        const p = flightOf(lot, t);
        expect(Math.hypot(p.x - last.x, p.y - last.y)).toBeLessThan(8);
        expect(Math.abs(p.x)).toBeLessThan(33);
        expect(Math.abs(p.y)).toBeLessThan(17);
        last = p;
      }
    }
  });

  it('has a picture for the reeds and dead trees the map set there', () => {
    let n = 0;
    for (const [i, list] of map.props)
      for (const p of list) {
        const own = marshPicture(map, i % map.w, Math.floor(i / map.w), p);
        if (!own) continue;
        n++;
        expect(climateAtIndex(map, i)).toBe(Biome.Swamp);
        expect(atlasFile.frames).toHaveProperty([own.key]);
      }
    expect(n).toBeGreaterThan(3);
  });
});

describe("the marsh's pictures", () => {
  const keys = Object.keys(atlasFile.frames);

  it('has a reflection for each thing whose foot is sunk', () => {
    const wet = keys.filter((k) => k.endsWith('_wet'));
    expect(wet.length).toBeGreaterThan(5);
    for (const k of wet) expect(keys).toContain(k.slice(0, -4));
  });

  it('is wet only on open marsh, off real water', () => {
    const map = generateMap(777, { w: 128, h: 128 });
    let n = 0;
    for (let y = 0; y < map.h; y++)
      for (let x = 0; x < map.w; x++) {
        if (!wetAt(map, x, y)) continue;
        n++;
        const i = y * map.w + x;
        expect(climateAtIndex(map, i)).toBe(Biome.Swamp);
        for (const j of [i - 1, i + 1, i - map.w, i + map.w])
          expect(map.terrain[j]).not.toBe(Terrain.Water);
      }
    expect(n).toBeGreaterThan(20);
  });

  it('has water under every hut, landing, boat and nest', () => {
    const map = generateMap(4242, { w: 128, h: 128 }),
      wells = wellsOf(map);
    expect(wells.length).toBeGreaterThan(6);
    let open = 0;
    for (let k = 0; k < wells.length; k += 3)
      if (wetAt(map, wells[k] - map.originX, wells[k + 1] - map.originY)) open++;
    // all but what stands beside a river, whose own bank stays
    expect(open / (wells.length / 3)).toBeGreaterThan(0.6);
  });
});
