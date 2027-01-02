import { describe, expect, it } from 'vitest';
import atlas from '../../../public/assets/land_taiga.json';
import { SEASONS } from '../../sim/weather';
import { generateMap } from '../../world/mapgen';
import { Biome, Terrain, climateAtIndex } from '../../world/tiles';
import { Material } from '../landscapeModel';
import { coatOf } from '../seasonCoat';
import { BODY_PX, PAINTED, habitatsAt, type Land, type Member } from '../wildlifeRules';
import { swells, type Spot } from './ground';
import { TAIGA_PLACES } from './places/taiga';
import { placesFor } from './places';
import { darkAt, taiga, wetAt } from './taiga';

const frames: Record<string, { w: number }> = atlas.frames;
const spot = (wx: number, wy: number, more: Partial<Spot> = {}): Spot => ({
  seed: 5,
  wx,
  wy,
  ...swells(wx, wy),
  ...{ hid: 0, root: 0, step: 0, frost: 0, shore: 0, grove: 0, well: 0 },
  ...{ sand: 0, wood: 0, cold: 1, marsh: 0, stone: 0, water: 0, grass: 0, mesa: 0 },
  ...{
    calm: 1,
    slope: 0,
    trod: 0,
    crown: 0,
    shed: 0,
    root: 0,
    glade: 0,
    high: 0,
    step: 0,
    frost: 0,
  },
  ...more,
});
const STILL: number[] = [Material.River, Material.Ice];

describe('the cold country', () => {
  it('has small pools, in every season, none at the edge of a level or by real water', () => {
    for (const season of SEASONS) {
      const pool = taiga(season).layers.find((l) => STILL.includes(l.surface))!.lies!,
        n = 240,
        step = 0.5,
        wet = new Uint8Array(n * n);
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const at = [x * step, y * step] as const;
          if (pool(spot(...at)) <= 0) continue;
          wet[y * n + x] = 1;
          expect(pool(spot(...at, { calm: 0.5 }))).toBeLessThan(0);
          expect(pool(spot(...at, { water: 0.2 }))).toBeLessThan(0);
        }
      // the largest of them, by what hangs together
      let most = 0,
        all = 0;
      for (let i = 0; i < wet.length; i++) {
        if (!wet[i]) continue;
        let size = 0;
        const open = [i];
        wet[i] = 0;
        while (open.length) {
          const k = open.pop()!;
          size++;
          for (const j of [k - 1, k + 1, k - n, k + n])
            if (wet[j]) {
              wet[j] = 0;
              open.push(j);
            }
        }
        most = Math.max(most, size);
        all += size;
      }
      expect(all, season).toBeGreaterThan(0);
      expect(all / (n * n), season).toBeLessThan(0.06);
      // tiles: far from the size of a lake one builds round
      expect(most * step * step, season).toBeLessThan(6);
    }
  });

  it('sets nothing in a pool, wherever the ground may have one', () => {
    for (const season of SEASONS) {
      const pool = taiga(season).layers.find((l) => STILL.includes(l.surface))!.lies!;
      for (let k = 0; k < 20000; k++) {
        const x = (k % 160) * 0.37,
          y = Math.floor(k / 160) * 0.41;
        if (pool(spot(x, y)) > 0) expect(wetAt(x, y), `${season} ${x} ${y}`).toBe(true);
      }
    }
    expect(TAIGA_PLACES.wet).toBe(wetAt);
    const map = generateMap(31337, { w: 96, h: 96 }),
      open = { occupied: () => false, paved: () => false, deck: () => false };
    let stands = 0;
    for (let y = 0; y < map.h; y++)
      for (let x = 0; x < map.w; x++) {
        if (climateAtIndex(map, y * map.w + x) !== Biome.Taiga) continue;
        for (const p of placesFor(map, x, y, open)) {
          if (!p.id.startsWith('land_taiga/') || p.flat) continue;
          stands++;
          expect(wetAt(p.x + map.originX, p.y + map.originY), p.id).toBe(false);
        }
      }
    expect(stands).toBeGreaterThan(50);
  });

  it('tells what ground is dark: every pool and its rim, and some of the bog about it, but not most of the land', () => {
    const pool = taiga('summer').layers.find((l) => STILL.includes(l.surface))!.lies!;
    let dark = 0;
    for (let k = 0; k < 20000; k++) {
      const x = (k % 160) * 0.37,
        y = Math.floor(k / 160) * 0.41;
      if (darkAt(x, y)) dark++;
      if (pool(spot(x, y)) > 0) expect(darkAt(x, y), `${x} ${y}`).toBe(true);
      if (darkAt(x, y)) expect(darkAt(x, y, true), `${x} ${y}`).toBe(true);
    }
    expect(dark / 20000).toBeGreaterThan(0.01);
    expect(dark / 20000).toBeLessThan(0.3);
  });

  it('lies under its own snow in winter only', () => {
    for (const season of SEASONS) expect(!!taiga(season).snow).toBe(season === 'winter');
  });

  it('has every painted animal, its steps and its true width', () => {
    for (const [who, key] of Object.entries(PAINTED)) {
      if (!key?.startsWith('land_taiga/')) continue;
      for (const suffix of ['', '_walk0', '_walk1', '_walk2', '_walk3'])
        expect(frames, key + suffix).toHaveProperty([key + suffix]);
      // the frame holds its contact shadow too, which reaches out a little past it
      const wide = frames[key].w / atlas.resolution,
        body = BODY_PX[who as Member];
      expect(wide, key).toBeGreaterThan(body);
      expect(wide, key).toBeLessThan(body * 1.25);
      expect(coatOf(key)).toBe('none');
    }
  });

  it('is where elk, reindeer and bears live, and nowhere else', () => {
    const land = (biome: number): Land => ({
      ...{ w: 9, h: 9, seed: 1, originX: 0, originY: 0 },
      terrain: new Uint8Array(81).fill(Terrain.Grass),
      biome: new Uint8Array(81).fill(biome),
    });
    expect(habitatsAt(land(Biome.Taiga), 4, 4)).toEqual(
      expect.arrayContaining(['elk', 'reindeer', 'bear']),
    );
    for (const kind of habitatsAt(land(Biome.Plains), 4, 4))
      expect(['elk', 'reindeer', 'bear']).not.toContain(kind);
  });
});
