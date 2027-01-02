import { describe, expect, it } from 'vitest';
import { emptyMap } from '../world/mapgen';
import { Biome, Terrain, type GameMap } from '../world/tiles';
import {
  ICE_HOLDS,
  ICE_STEPS,
  ICED_MUL,
  NEVER,
  TUG_LEVEL,
  TUG_MUL,
  harbourIce,
  iceMoved,
  iceMul,
  iceNeeds,
  icedAt,
} from './ice';
import { stationDef } from './stations';

const N = 40,
  MID = 20;
/** Land of one climate with a round water of radius `r` in its middle. */
function lake(climate: Biome, r: number): GameMap {
  const map = emptyMap(1, N, N, Terrain.Grass);
  map.climate = new Uint8Array(N * N).fill(climate);
  map.biome.fill(climate);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++)
      if (Math.hypot(x - MID, y - MID) <= r) map.terrain[y * N + x] = Terrain.Water;
  return map;
}
const middle = (map: GameMap) => iceNeeds(map)[MID * N + MID];

describe('the frost a water needs to close', () => {
  it('is none in the desert, less in the taiga than on the plains, more in a swamp', () => {
    expect(middle(lake(Biome.Desert, 4))).toBe(NEVER);
    expect(middle(lake(Biome.Taiga, 4))).toBeLessThan(middle(lake(Biome.Plains, 4)));
    expect(middle(lake(Biome.Swamp, 4))).toBeGreaterThan(middle(lake(Biome.Plains, 4)));
  });

  it('is less for a pond than for a lake, and grows from the shore of a lake to its middle', () => {
    expect(middle(lake(Biome.Plains, 2))).toBeLessThan(middle(lake(Biome.Plains, 9)));
    const needs = iceNeeds(lake(Biome.Plains, 9));
    for (let x = MID - 8; x < MID; x++)
      expect(needs[MID * N + x]).toBeLessThanOrEqual(needs[MID * N + x + 1]);
    expect(needs[MID * N + MID - 9]).toBeLessThan(needs[MID * N + MID]);
  });

  it('is more for a river the more it carries, and more than for a pond', () => {
    const river = (flow: number) => {
      const map = lake(Biome.Plains, 0);
      map.flowDir = new Uint8Array(N * N);
      map.flow = new Uint16Array(N * N);
      for (let x = 0; x < N; x++) {
        map.terrain[MID * N + x] = Terrain.Water;
        map.flowDir[MID * N + x] = 2;
        map.flow[MID * N + x] = flow;
      }
      return middle(map);
    };
    expect(river(150)).toBeGreaterThan(middle(lake(Biome.Plains, 2)));
    expect(river(3000)).toBeGreaterThan(river(300));
  });

  it('is out of reach for the sea but on a cold coast', () => {
    const sea = (climate: Biome) => {
      const map = lake(climate, 6);
      for (let i = 0; i < N * N; i++)
        if (map.terrain[i] === Terrain.Water) map.biome[i] = map.climate![i] = Biome.Ocean;
      return iceNeeds(map)[MID * N + MID - 6];
    };
    expect(sea(Biome.Plains)).toBe(NEVER);
    expect(sea(Biome.Taiga)).toBeLessThan(ICE_STEPS);
    expect(sea(Biome.Taiga)).toBeGreaterThan(iceNeeds(lake(Biome.Taiga, 6))[MID * N + MID - 6]);
  });

  it('is none on dry land', () => {
    const map = lake(Biome.Taiga, 3),
      needs = iceNeeds(map);
    for (let i = 0; i < N * N; i++)
      if (map.terrain[i] !== Terrain.Water) expect(needs[i]).toBe(NEVER);
  });
});

describe('ice that holds', () => {
  it('comes with the frost and goes with it', () => {
    const map = lake(Biome.Plains, 2),
      need = middle(map) / ICE_STEPS;
    expect(icedAt(map, 0, MID, MID)).toBe(false);
    expect(icedAt(map, need, MID, MID)).toBe(false);
    expect(icedAt(map, need + ICE_HOLDS + 0.01, MID, MID)).toBe(true);
    expect(icedAt(map, 1, 0, 0)).toBe(false);
    expect(icedAt(map, 1, -1, MID)).toBe(false);
  });

  it('knows of water that was dug since', () => {
    const map = lake(Biome.Plains, 2);
    expect(icedAt(map, 1, 5, 5)).toBe(false);
    map.terrain[5 * N + 5] = Terrain.Water;
    iceMoved(map);
    expect(icedAt(map, 1, 5, 5)).toBe(true);
  });
});

describe('a harbour in the ice', () => {
  const def = stationDef('harbour'),
    // its jetty runs from the shore into the lake
    port = { def, x: MID, y: MID + 9, rot: 0, level: 1 };

  it('is shut in by the frost, and no other station is', () => {
    const map = lake(Biome.Taiga, 9);
    expect(harbourIce(map, 0, port)).toBe(0);
    let last = 0;
    for (let frost = 0; frost <= 1; frost += 0.1) {
      const now = harbourIce(map, frost, port);
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
    expect(last).toBeGreaterThan(0.5);
    expect(harbourIce(map, 1, { ...port, def: stationDef('farm') })).toBe(0);
    expect(harbourIce(lake(Biome.Desert, 9), 1, port)).toBe(0);
  });

  it('lands less, and more again with a tug', () => {
    expect(iceMul(0, 1)).toBe(1);
    expect(iceMul(1, 1)).toBeCloseTo(ICED_MUL);
    expect(iceMul(1, TUG_LEVEL)).toBeCloseTo(TUG_MUL);
    expect(iceMul(0.5, 1)).toBeGreaterThan(iceMul(1, 1));
  });
});
