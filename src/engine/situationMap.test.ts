import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Builder } from '../sim/build';
import type { Building } from '../sim/buildings';
import { Economy } from '../sim/economy';
import { DEFAULT_RULES, rules } from '../sim/rules';
import { resetStationIds, type Station } from '../sim/stations';
import { storeWith } from '../testing/storeFixtures';
import { emptyMap } from '../world/mapgen';
import { RegionState } from '../world/regions';
import { Terrain } from '../world/tiles';
import { makePiece, TrackGraph } from '../world/track';
import { Dir } from './iso';
import { BRIDGE_APPROACH, WorldSituationMap } from './situationMap';

vi.mock('./audio', () => ({ sfx: vi.fn() }));

const SIDE = 30;
const ROW = 10;
beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  resetStationIds();
});

/** Flat grass with a straight branch line along ROW, from x = 2 to x = 25. */
function world() {
  const map = emptyMap(5, SIDE, SIDE, Terrain.Grass);
  const track = new TrackGraph(SIDE, SIDE);
  const builder = new Builder(
    map,
    new RegionState(map),
    track,
    new Economy(),
    storeWith({}).stores,
  );
  builder.free = true;
  const along = [0, 1].find((rot) => makePiece('straight', rot).links[0].includes(Dir.E))!;
  for (let x = 2; x <= 25; x++) track.set(x, ROW, makePiece('straight', along));
  const platform = (x: number, y = ROW) =>
    builder.buildings.set(y * SIDE + x, {
      id: 'bridge_wood',
      x,
      y,
      acc: 0,
      active: false,
      rate: 0,
      rot: 0,
    } as Building);
  return { builder, track, platform, places: new WorldSituationMap(() => builder) };
}
const key = (x: number, y = ROW) => y * SIDE + x;
const xs = (tiles: number[]) => tiles.map((k) => k % SIDE).sort((a, b) => a - b);

describe('the places of situations', () => {
  it('a bare world has none', () => {
    const { places } = world();
    for (const kind of ['line', 'bridge', 'depot'] as const)
      expect(places.candidates(kind)).toEqual([]);
    expect(places.width).toBe(SIDE);
  });

  it('a bridge is one place however many platforms it has, and needs rail', () => {
    const { places, platform } = world();
    for (const x of [8, 9, 10, 16]) platform(x);
    platform(20, 20);
    expect(places.candidates('bridge').map((c) => c.id)).toEqual([key(8), key(16)]);
    expect(places.candidates('bridge')[0].focus).toEqual({ x: 9, y: ROW });
    expect(xs(places.tiles('bridge', key(8), 5))).toEqual([7, 8, 9, 10, 11]);
    expect(BRIDGE_APPROACH).toBe(1);
  });

  it('a bridge built longer stays the same place; one taken down, or without rail, is gone', () => {
    const { builder, places, platform, track } = world();
    for (const x of [8, 9]) platform(x);
    expect(places.exists('bridge', key(8))).toBe(true);
    platform(7);
    expect(places.candidates('bridge')[0].id).toBe(key(7));
    expect(places.exists('bridge', key(8))).toBe(true);
    expect(xs(places.tiles('bridge', key(8), 5))).toEqual([6, 7, 8, 9, 10]);
    track.remove(8, ROW);
    expect(places.exists('bridge', key(8))).toBe(false);
    builder.buildings.delete(key(9));
    expect(places.exists('bridge', key(9))).toBe(false);
  });

  it('a line is the rail within its steps of a station, and goes with the station', () => {
    const { builder, places } = world();
    let s: Station | null = null;
    for (const y of [9, 8, 11])
      for (const rot of [0, 1, 2, 3]) s ??= builder.placeStation(12, y, 'station', rot);
    if (!s) throw new Error('no room for the station');
    const [c] = places.candidates('line');
    expect(c.id).toBe(s.id);
    const near = xs(places.tiles('line', s.id, 0));
    const far = xs(places.tiles('line', s.id, 3));
    expect(near.length).toBeGreaterThan(0);
    expect(far[0]).toBe(near[0] - 3);
    expect(far.at(-1)).toBe(near.at(-1)! + 3);
    expect(far.length).toBe(far.at(-1)! - far[0] + 1);
    expect(places.exists('line', s.id)).toBe(true);
    expect(places.exists('depot', s.id)).toBe(false);
    builder.stations.splice(builder.stations.indexOf(s), 1);
    expect(places.exists('line', s.id)).toBe(false);
    expect(places.candidates('line')).toEqual([]);
  });

  it('a depot is a place of its own with no tiles, and no line', () => {
    const { builder, places } = world();
    const s = [0, 1, 2, 3].flatMap((rot) => builder.placeStation(26, ROW, 'depot', rot) ?? [])[0];
    expect(s?.def.depot).toBeTruthy();
    expect(places.candidates('depot').map((c) => c.id)).toEqual([s.id]);
    expect(places.candidates('line')).toEqual([]);
    expect(places.tiles('depot', s.id, 5)).toEqual([]);
    expect(places.exists('depot', s.id)).toBe(true);
  });
});
