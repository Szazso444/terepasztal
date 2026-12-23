import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DIR_DX, DIR_DY, opposite } from '../engine/iso';
import { DEFAULT_CONTENT, validateContent, type ContentBundle } from '../data/content';
import { STR } from '../strings';
import { storeWith } from '../testing/storeFixtures';
import { emptyMap } from '../world/mapgen';
import { RegionState } from '../world/regions';
import { Terrain } from '../world/tiles';
import { TrackGraph } from '../world/track';
import { Builder } from './build';
import { doorsOf, streetDoor } from './doors';
import { Economy } from './economy';
import { FAIRWAY, jettyTiles, seaward } from './harbour';
import { BUILDING_ROTATIONS } from './rotation';
import { DEFAULT_RULES, rules } from './rules';
import { STATION_DEFS, stationDef, stationFootprint } from './stations';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
beforeEach(() => Object.assign(rules, DEFAULT_RULES));

const SIZE = 30,
  X = 14,
  Y = 14,
  ROTS = Array.from({ length: BUILDING_ROTATIONS }, (_, r) => r),
  def = stationDef('harbour'),
  key = (t: { x: number; y: number }) => `${t.x},${t.y}`;

/** Grass with a harbour site turned to `rot`: rails along its front, `deep` rows of water behind. */
function shore(rot: number, deep = def.jetty! + FAIRWAY) {
  const map = emptyMap(7, SIZE, SIZE, Terrain.Grass),
    regions = new RegionState(map);
  for (let i = 0; i < regions.unlocked.length; i++) regions.own(i);
  const builder = new Builder(
    map,
    regions,
    new TrackGraph(SIZE, SIZE),
    new Economy(),
    storeWith({}).stores,
  );
  builder.free = true;
  for (const t of jettyTiles({ ...def, jetty: deep }, X, Y, rot))
    map.terrain[t.y * SIZE + t.x] = Terrain.Water;
  const front = doorsOf(def, X, Y, rot).find((d) => d.kind === 'platform')!;
  builder.track.place(front.reach.x, front.reach.y, 'straight', DIR_DX[front.side] ? 1 : 0);
  return { map, builder };
}

describe('a harbour', () => {
  it('lies between its rails and its jetty, whichever way it is turned', () => {
    for (const rot of ROTS) {
      const doors = doorsOf(def, X, Y, rot),
        front = doors.find((d) => d.kind === 'platform')!,
        house = new Set(stationFootprint('harbour', X, Y, rot).map(key)),
        tiles = jettyTiles(def, X, Y, rot),
        out = seaward(rot);
      expect(out).toBe(opposite(front.side));
      expect(new Set(tiles.map(key)).size).toBe(def.jetty! * def.span!.w);
      for (const t of tiles) expect(house.has(key(t))).toBe(false);
      // the first row lies along the back wall, each next one a tile further out
      const w = def.span!.w;
      tiles.forEach((t, n) => {
        const inland = { x: t.x - DIR_DX[out], y: t.y - DIR_DY[out] };
        expect(n < w ? house.has(key(inland)) : key(tiles[n - w]) === key(inland)).toBe(true);
      });
      // its road comes to an end wall, neither onto the rails nor into the water
      const street = streetDoor(def, X, Y, rot);
      expect(street.side % 2).not.toBe(front.side % 2);
      expect(tiles.map(key)).not.toContain(key(street.reach));
    }
  });

  it('is the only station with a jetty', () => {
    expect(STATION_DEFS.filter((d) => d.jetty).map((d) => d.id)).toEqual(['harbour']);
    for (const d of STATION_DEFS) if (!d.jetty) expect(jettyTiles(d, X, Y, 0)).toEqual([]);
  });

  it('is built with water behind it, and turns its back to the water by itself', () => {
    for (const rot of ROTS) {
      const { builder } = shore(rot);
      expect(builder.stationFacingRots('harbour', X, Y)).toEqual([rot]);
      for (const r of ROTS)
        expect(builder.checkStation(X, Y, 'harbour', r).ok, `site ${rot}, turned ${r}`).toBe(
          r === rot,
        );
      expect(builder.placeStation(X, Y, 'harbour', rot)).not.toBeNull();
    }
  });

  it('is refused without room for the jetty and the boats', () => {
    const want = STR.build.besideWater.harbour;
    for (const rot of ROTS) {
      for (let deep = 1; deep < def.jetty! + FAIRWAY; deep++)
        expect(shore(rot, deep).builder.checkStation(X, Y, 'harbour', rot).reason).toBe(want);
      for (const gap of jettyTiles(def, X, Y, rot, FAIRWAY)) {
        const { map, builder } = shore(rot);
        map.terrain[gap.y * SIZE + gap.x] = Terrain.Sand;
        expect(builder.checkStation(X, Y, 'harbour', rot).reason, key(gap)).toBe(want);
      }
    }
  });

  it('is refused where a bridge crosses, and lets none be built through its jetty', () => {
    for (const rot of ROTS)
      for (const t of jettyTiles(def, X, Y, rot)) {
        const { builder } = shore(rot);
        expect(builder.placeBuilding(t.x, t.y, 'bridge_wood')).not.toBeNull();
        expect(builder.checkStation(X, Y, 'harbour', rot).reason).toBe(STR.build.jettyTaken);
        const open = shore(rot).builder;
        const s = open.placeStation(X, Y, 'harbour', rot)!;
        expect(open.jettyAt(t.x, t.y)).toBe(s);
        expect(open.checkBuilding(t.x, t.y, 'bridge_wood').reason).toBe(STR.build.occupied);
        // once it is gone the water is free again
        open.removeStation(s);
        expect(open.jettyAt(t.x, t.y)).toBeUndefined();
        expect(open.checkBuilding(t.x, t.y, 'bridge_wood').ok).toBe(true);
      }
  });

  it('does not share its water with another harbour', () => {
    const { builder, map } = shore(0, 5);
    expect(builder.placeStation(X, Y, 'harbour', 0)).not.toBeNull();
    // the opposite shore: its jetty would run into the first one's
    const far = Y - 4;
    for (let x = X; x < X + 2; x++) map.terrain[far * SIZE + x] = Terrain.Grass;
    builder.track.place(X, far - 1, 'straight', 0);
    expect(builder.checkStation(X, far, 'harbour', 2).reason).toBe(STR.build.jettyTaken);
  });

  it('lands fish: food, the more the more water lies round it', () => {
    expect(def.produces.map((p) => p.cargo)).toEqual(['food']);
    const small = shore(0).builder,
      wide = shore(0);
    for (let y = 0; y < Y; y++)
      for (let x = 0; x < SIZE; x++) wide.map.terrain[y * SIZE + x] = Terrain.Water;
    expect(wide.builder.harvestFactor(X, Y, 'harbour')).toBeGreaterThan(
      small.harvestFactor(X, Y, 'harbour'),
    );
  });

  it('has a jetty of whole tiles, or the content is refused', () => {
    for (const jetty of [0, -1, 1.5, '2', true]) {
      const c = structuredClone(DEFAULT_CONTENT) as ContentBundle;
      (c.stations.defs.find((d) => d.id === 'harbour') as unknown as { jetty: unknown }).jetty =
        jetty;
      expect(
        validateContent(c).some((p) => /harbour.*jetty/.test(p)),
        String(jetty),
      ).toBe(true);
    }
  });
});
