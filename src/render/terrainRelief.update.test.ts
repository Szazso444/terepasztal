import { describe, it, expect } from 'vitest';
import { MAX_LEVEL, NO_LEVEL } from '../world/elevation';
import { emptyMap, generateMap } from '../world/mapgen';
import { Terrain, type GameMap } from '../world/tiles';
import { SEEDS, forAll } from '../testing/property';
import type { Rng } from '../engine/rng';
import {
  buildRelief,
  levelReach,
  reliefTop,
  updateRelief,
  DEFAULT_RELIEF,
  type TerrainRelief,
} from './terrainRelief';

const GROUND = [Terrain.Grass, Terrain.Hill, Terrain.Mountain, Terrain.Water, Terrain.Ice];

/** A ground edit as the game makes one: a tile's level plane value and maybe its terrain. */
function edit(map: GameMap, rng: Rng, k: number) {
  const plane = (map.groundLevel ??= new Uint8Array(map.w * map.h).fill(NO_LEVEL));
  const roll = rng.next();
  if (roll < 0.2) plane[k] = NO_LEVEL;
  else if (roll < 0.35) plane[k] = 0;
  else plane[k] = rng.int(0, MAX_LEVEL);
  if (rng.next() < 0.4) map.terrain[k] = GROUND[rng.int(0, GROUND.length - 1)];
}

/** Every interior cell's reliefTop, which reads the relief's cached terrace caps. */
function cellTops(map: GameMap, relief: TerrainRelief) {
  const tops: number[] = [];
  for (let y = 0; y < map.h - 1; y++)
    for (let x = 0; x < map.w - 1; x++) tops.push(reliefTop(map, relief, x, y, x, y));
  return tops;
}

function sameRelief(map: GameMap, edits: Set<number>, before = buildRelief(map, new Set())) {
  // Read the caps first, so the update has a cache to keep true rather than one to build afresh.
  reliefTop(map, before, 1, 1, 1, 1);
  const ok = updateRelief(map, before, DEFAULT_RELIEF, edits);
  if (!ok) return 'rebuild';
  const full = buildRelief(map, new Set());
  expect(cellTops(map, before)).toEqual(cellTops(map, full));
  expect(before.tiles).toEqual(full.tiles);
  expect(before.corners).toEqual(full.corners);
  expect(before.centres).toEqual(full.centres);
  expect(before.lift).toEqual(full.lift);
  expect(before.narrow).toEqual(full.narrow);
  expect(before.top).toBe(full.top);
  expect(before.softFrom).toBe(full.softFrom);
  return 'update';
}

describe('updateRelief', () => {
  it('equals a full rebuild after random ground edits', () => {
    let updated = 0;
    forAll(
      (rng) => {
        const size = 64,
          map = generateMap(rng.int(0, 1e6), { w: size, h: size });
        const before = buildRelief(map, new Set()),
          edits = new Set<number>();
        for (let n = rng.int(1, 4); n > 0; n--) edits.add(rng.int(0, map.w * map.h - 1));
        for (const k of edits) edit(map, rng, k);
        return { map, before, edits };
      },
      ({ map, before, edits }) => {
        if (sameRelief(map, edits, before) === 'update') updated++;
      },
      { seeds: SEEDS.slice(0, 10) },
    );
    expect(updated).toBeGreaterThan(5);
  }, 30_000);

  it('equals a full rebuild on a map without a generated level plane', () => {
    let updated = 0;
    forAll(
      (rng) => {
        const map = emptyMap(rng.int(0, 1e6), 150, 150);
        for (let n = 0; n < 900; n++)
          map.terrain[rng.int(0, 150 * 150 - 1)] = GROUND[rng.int(0, 4)];
        const plane = (map.groundLevel = new Uint8Array(150 * 150).fill(NO_LEVEL));
        for (let n = 0; n < 60; n++) plane[rng.int(0, 150 * 150 - 1)] = rng.int(0, MAX_LEVEL);
        const before = buildRelief(map, new Set()),
          edits = new Set<number>();
        for (let n = rng.int(1, 3); n > 0; n--) edits.add(rng.int(0, 150 * 150 - 1));
        for (const k of edits) edit(map, rng, k);
        return { map, before, edits };
      },
      ({ map, before, edits }) => {
        if (sameRelief(map, edits, before) === 'update') updated++;
      },
      { seeds: SEEDS.slice(0, 12) },
    );
    expect(updated).toBeGreaterThan(6);
  }, 30_000);

  it('reaches as far as a level can be moved', () => {
    // a plateau at the top level; cutting its middle to the sea moves tiles levelReach away
    const map = emptyMap(5, 141, 141);
    map.groundLevel = new Uint8Array(141 * 141).fill(MAX_LEVEL);
    const before = buildRelief(map, new Set()),
      k = 70 * 141 + 70;
    expect(before.tiles![k]).toBe(MAX_LEVEL);
    map.groundLevel[k] = 0;
    expect(sameRelief(map, new Set([k]), before)).toBe('update');
    const full = buildRelief(map, new Set());
    expect(full.tiles![70 * 141 + 70 + levelReach(map)]).toBeLessThan(MAX_LEVEL);
  });

  it('keeps glacier banks and the top exact, and gives way to a rebuild when ice comes or goes', () => {
    const map = emptyMap(9, 150, 150);
    for (let y = 60; y < 90; y++)
      for (let x = 10; x < 30; x++) map.terrain[y * 150 + x] = Terrain.Ice;
    const before = buildRelief(map, new Set());
    expect(before.lift).toBeDefined();
    const k = 75 * 150 + 9;
    map.terrain[k] = Terrain.Ice; // ice at the edge of the sheet, land beside it
    map.groundLevel = new Uint8Array(150 * 150).fill(NO_LEVEL);
    map.groundLevel[k] = 6;
    expect(sameRelief(map, new Set([k]), before)).toBe('update');
    // the last ice goes
    const lone = emptyMap(9, 150, 150);
    lone.terrain[5 * 150 + 5] = Terrain.Ice;
    const r = buildRelief(lone, new Set());
    lone.terrain[5 * 150 + 5] = Terrain.Grass;
    expect(sameRelief(lone, new Set([5 * 150 + 5]), r)).toBe('rebuild');
  });

  it('lowers top when the highest ground is cut down', () => {
    const map = emptyMap(3, 150, 150);
    map.groundLevel = new Uint8Array(150 * 150).fill(NO_LEVEL);
    map.groundLevel[75 * 150 + 75] = 6;
    const before = buildRelief(map, new Set()),
      high = before.top;
    map.groundLevel[75 * 150 + 75] = 0;
    expect(sameRelief(map, new Set([75 * 150 + 75]), before)).toBe('update');
    expect(before.top).toBeLessThan(high);
  });
});
