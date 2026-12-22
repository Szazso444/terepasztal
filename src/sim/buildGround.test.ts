import { describe, it, expect, beforeEach, vi } from 'vitest';
import { emptyMap } from '../world/mapgen';
import { TERRAIN_NAMES, Terrain, type GameMap, type PropKind } from '../world/tiles';
import { RegionState } from '../world/regions';
import { TrackGraph } from '../world/track';
import { NO_LEVEL, tileLevels } from '../world/elevation';
import { Builder, DECOR_DEFS, unbuildable } from './build';
import { BUILDING_DEFS } from './buildings';
import { Economy } from './economy';
import { STATION_DEFS, Station, stationFootprint, stationGates } from './stations';
import { depotSiteBlocked } from './startDepot';
import { DEFAULT_RULES, rules } from './rules';
import { STAND_ON } from '../data/content';
import { STR } from '../strings';
import { waterBehind } from '../testing/harbourGround';
import { storeWith } from '../testing/storeFixtures';

// the build rules play a sound when a piece goes down
vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
beforeEach(() => Object.assign(rules, DEFAULT_RULES));

const SIZE = 24;
/** where each object is tried: far enough in that every footprint, gate and neighbour fits */
const X = 10;
const Y = 10;
const ALL = TERRAIN_NAMES.map((_, i) => i as Terrain);
const name = (t: Terrain) => TERRAIN_NAMES[t];

/**
 * The terrain rule as it stood before one helper served every check, written out per kind: the
 * terrains each refused (all with one reason then). The checks are held to it, so a terrain
 * refused before is refused still and one accepted is accepted still.
 */
const REFUSED_BEFORE: Record<string, readonly Terrain[]> = {
  station: [Terrain.Water, Terrain.Rock, Terrain.Mountain, Terrain.Ice],
  works: [Terrain.Water, Terrain.Rock, Terrain.Mountain, Terrain.Ice],
  decor: [Terrain.Water, Terrain.Rock, Terrain.Mountain, Terrain.Ice],
  platform: [Terrain.Rock, Terrain.Mountain, Terrain.Ice],
  depot: [Terrain.Water, Terrain.Rock, Terrain.Mountain, Terrain.Ice],
};

/** A builder in editor mode (no cost, no age or chunk lock) on level grass, every chunk owned. */
function grassWorld() {
  const map = emptyMap(7, SIZE, SIZE, Terrain.Grass);
  const regions = new RegionState(map);
  for (let i = 0; i < regions.unlocked.length; i++) regions.own(i);
  const builder = new Builder(
    map,
    regions,
    new TrackGraph(SIZE, SIZE),
    new Economy(),
    storeWith({}).stores,
  );
  builder.free = true;
  builder.groundCheck = () => true;
  return { map, builder };
}
function paint(map: GameMap, tiles: readonly { x: number; y: number }[], t: Terrain) {
  for (const p of tiles) map.terrain[p.y * map.w + p.x] = t;
}

/**
 * What the check must answer for a kind on terrain `t` when nothing but the ground is in
 * question: the terrain's own refusal where the kind was refused before, else `otherwise`.
 */
function expected(kind: keyof typeof REFUSED_BEFORE, t: Terrain, otherwise: string | undefined) {
  return REFUSED_BEFORE[kind].includes(t) ? STR.build.nothingOn[name(t) as 'water'] : otherwise;
}

describe('unbuildable', () => {
  it('names the ground in each refusal, with the tile titles the tooltip uses', () => {
    const said = ALL.map(unbuildable).filter((r): r is string => r !== null);
    // one refusal for each terrain nothing stands on, each its own
    expect(new Set(said).size).toBe(said.length);
    for (const t of ALL) {
      const r = unbuildable(t);
      if (r === null) continue;
      // the tile reads Glacier and the refusal says ice (#358)
      const ground = t === Terrain.Ice ? 'ice' : STR.tile.terrain[name(t)].toLowerCase();
      expect(r.toLowerCase(), name(t)).toContain(ground);
      expect(r, name(t)).not.toMatch(/stone field|grassland/i);
    }
    expect(Object.values(STR.build.nothingOn).sort()).toEqual([...said].sort());
  });

  it('refuses exactly the terrains every kind refused before', () => {
    for (const t of ALL)
      expect(unbuildable(t) !== null, name(t)).toBe(REFUSED_BEFORE.station.includes(t));
  });

  it('leaves open exactly the ground a station may be held to', () => {
    // `standOn` takes its terrains from STAND_ON, which is meant to be the ground something can be
    // built on: a terrain in it that the helper refuses would make a station held to it unplaceable,
    // and a terrain the helper opens that it lacks could never be listed
    const open = ALL.filter((t) => unbuildable(t) === null).map(name);
    expect([...STAND_ON].sort()).toEqual(open.sort());
  });
});

describe('the ground each kind stands on, against the rule before the helper', () => {
  it('stations: refused where they were, with the ground named, and accepted elsewhere', () => {
    // The pump alone has ground rules of its own (#320): beside water, it is refused where every
    // station was and, of the rest, takes only the ground it lists. pumpPlacement.test.ts has more.
    expect(STATION_DEFS.filter((d) => d.standOn || d.needsWater).map((d) => d.id)).toEqual([
      'pump',
    ]);
    let tried = 0;
    for (const def of STATION_DEFS.filter((d) => !d.depot))
      for (const t of ALL) {
        const { map, builder } = grassWorld();
        paint(map, stationFootprint(def.id, X, Y, 0), t);
        // the platform track on grass beside the station, and water on the far side
        builder.track.place(X - 1, Y, 'straight', 1, 'branch');
        if (def.needsWater) paint(map, [{ x: X + 1, y: Y }], Terrain.Water);
        waterBehind(map, def, X, Y);
        const own =
          // water at the foot of a hill lies too low for a harbour on it
          def.jetty && t === Terrain.Hill
            ? STR.build.besideWater.harbour
            : def.standOn && !(def.standOn as string[]).includes(name(t))
              ? STR.build.standOn[def.id]
              : undefined;
        const c = builder.checkStation(X, Y, def.id, 0);
        expect(c.reason, `${def.id} on ${name(t)}`).toBe(expected('station', t, own));
        expect(c.ok, `${def.id} on ${name(t)}`).toBe(c.reason === undefined);
        tried++;
      }
    expect(tried).toBeGreaterThanOrEqual(6 * ALL.length);
  });

  it('depot sheds, as a station: refused where they were, accepted elsewhere', () => {
    for (const def of STATION_DEFS.filter((d) => d.depot))
      for (const rot of [0, 1])
        for (const t of ALL) {
          const { map, builder } = grassWorld();
          paint(map, stationFootprint(def.id, X, Y, rot), t);
          const c = builder.checkStation(X, Y, def.id, rot);
          expect(c.reason, `${def.id} turned ${rot} on ${name(t)}`).toBe(
            expected('station', t, undefined),
          );
        }
  });

  it('works: refused where they were; a works with its own terrain keeps its own reason', () => {
    let tried = 0;
    for (const def of BUILDING_DEFS.filter((d) => !d.bridge))
      for (const t of ALL) {
        const { map, builder } = grassWorld();
        paint(map, [{ x: X, y: Y }], t);
        // the other rules met: its deposit on the tile, water on one side
        if (def.deposit)
          map.props.set(Y * map.w + X, [
            { kind: def.deposit as PropKind, variant: 0, ox: 0, oy: 0 },
          ]);
        if (def.needsWater) paint(map, [{ x: X + 1, y: Y }], Terrain.Water);
        const own =
          def.terrain && def.terrain !== name(t) ? STR.build.needTerrain(def.terrain) : undefined;
        const c = builder.checkBuilding(X, Y, def.id);
        expect(c.reason, `${def.id} on ${name(t)}`).toBe(expected('works', t, own));
        expect(c.ok, `${def.id} on ${name(t)}`).toBe(c.reason === undefined);
        tried++;
      }
    expect(tried).toBeGreaterThanOrEqual(5 * ALL.length);
  });

  it('bridge platforms: on water still, and refused only on rock and mountain', () => {
    const platforms = BUILDING_DEFS.filter((d) => d.bridge);
    expect(platforms.length).toBeGreaterThan(0);
    for (const def of platforms)
      for (const t of ALL) {
        const { map, builder } = grassWorld();
        paint(map, [{ x: X, y: Y }], t);
        const c = builder.checkBuilding(X, Y, def.id);
        expect(c.reason, `${def.id} on ${name(t)}`).toBe(expected('platform', t, undefined));
      }
  });

  it('decor: refused where it was off the track; a signal never asks the ground', () => {
    for (const def of DECOR_DEFS)
      for (const t of ALL) {
        const { map, builder } = grassWorld();
        paint(map, [{ x: X, y: Y }], t);
        const c = builder.checkDecor(X, Y, def.id);
        const ground = expected('decor', t, undefined);
        const want =
          def.onTrack && !def.anyTile
            ? STR.build.needTrackHere
            : (ground ?? (def.facesTrack ? STR.build.needTrack : undefined));
        expect(c.reason, `${def.id} on ${name(t)}`).toBe(want);
      }
  });

  it('the start depot: its shed and each gate refused where they were, accepted elsewhere', () => {
    let gates = 0;
    for (const def of STATION_DEFS.filter((d) => d.depot))
      for (const rot of [0, 1])
        for (const t of ALL) {
          const what = `${def.id} turned ${rot} on ${name(t)}`;
          const shed = grassWorld();
          paint(shed.map, stationFootprint(def.id, X, Y, rot), t);
          expect(depotSiteBlocked(shed.builder, def.id, X, Y, rot), `shed of ${what}`).toBe(
            expected('depot', t, undefined) ?? null,
          );
          for (const g of stationGates(def.id, X, Y, rot)) {
            const gate = grassWorld();
            paint(gate.map, [g], t);
            expect(depotSiteBlocked(gate.builder, def.id, X, Y, rot), `gate of ${what}`).toBe(
              expected('depot', t, undefined) ?? null,
            );
            gates++;
          }
        }
    expect(gates).toBeGreaterThan(0);
  });

  it('asks every tile of a footprint: one tile of a terrain decides as the whole would', () => {
    // a station wider than a tile is refused for any one tile of it where nothing can be built,
    // with that tile's ground named, and one tile of buildable ground changes nothing
    const wide = STATION_DEFS.filter((d) =>
      [0, 1].some((rot) => stationFootprint(d.id, X, Y, rot).length > 1),
    );
    expect(wide.length).toBeGreaterThan(0);
    let tried = 0;
    for (const def of wide)
      for (const rot of [0, 1, 2, 3]) {
        const foot = stationFootprint(def.id, X, Y, rot);
        for (const tile of foot)
          for (const t of ALL) {
            const what = `${def.id} turned ${rot}, ${name(t)} at ${tile.x},${tile.y}`;
            const station = grassWorld();
            paint(station.map, [tile], t);
            waterBehind(station.map, def, X, Y, rot);
            // (a harbour turned to r3 has its jetty on that side, so its track runs on the other)
            const beside = def.jetty && rot === 3 ? X + 1 : X - 1;
            if (!def.depot) station.builder.track.place(beside, Y, 'straight', 1, 'branch');
            // the water behind a harbour lies too low where its own corner is a hill
            const low = def.jetty && t === Terrain.Hill && tile.x === X && tile.y === Y;
            expect(station.builder.checkStation(X, Y, def.id, rot).reason, what).toBe(
              unbuildable(t) ?? (low ? STR.build.besideWater.harbour : undefined),
            );
            if (!def.depot) continue;
            const start = grassWorld();
            paint(start.map, [tile], t);
            expect(depotSiteBlocked(start.builder, def.id, X, Y, rot), `start ${what}`).toBe(
              unbuildable(t),
            );
            tried++;
          }
      }
    expect(tried).toBeGreaterThanOrEqual(4 * ALL.length);
  });

  it('gives one reason for a terrain, whatever is refused on it', () => {
    for (const t of ALL) {
      const { map, builder } = grassWorld();
      paint(map, [{ x: X, y: Y }], t);
      builder.track.place(X - 1, Y, 'straight', 1, 'branch');
      const reasons = new Set([
        builder.checkStation(X, Y, 'farm').reason,
        builder.checkBuilding(X, Y, 'windmill').reason,
        builder.checkDecor(X, Y, 'townhouse').reason,
      ]);
      expect([...reasons], name(t)).toEqual([unbuildable(t) ?? undefined]);
    }
  });
});

describe('Raise and Lower beside a piece that needs level ground', () => {
  const AT = { x: 20, y: 20 };
  const SIDE = { x: 19, y: 20 };
  const works = BUILDING_DEFS.find((d) => !d.bridge && !d.terrain && !d.deposit && !d.needsWater)!;
  const platform = BUILDING_DEFS.find((d) => d.bridge)!;
  const house = DECOR_DEFS.find((d) => !d.onTrack && !d.anyTile && !d.facesTrack)!;
  const pole = DECOR_DEFS.find((d) => d.anyTile)!;
  /** Each piece that needs level ground, stood on (20, 20). */
  const levelPieces: Record<string, (b: Builder) => void> = {
    works: (b) => void b.placeBuilding(AT.x, AT.y, works.id),
    curve: (b) => void b.track.place(AT.x, AT.y, 'curve', 0),
    switch: (b) => void b.track.place(AT.x, AT.y, 'switch', 0),
    crossing: (b) => void b.track.place(AT.x, AT.y, 'crossing', 0),
    station: (b) => void b.stations.push(new Station('quarry', AT.x, AT.y)),
    depot: (b) => void b.stations.push(new Station('depot', AT.x, AT.y)),
    house: (b) => void b.placeDecor(AT.x, AT.y, house.id, 0),
  };
  const refusedBeside = (builder: Builder, tile: typeof SIDE, delta: 1 | -1) => {
    expect(builder.checkGround([tile], delta)).toMatchObject({
      ok: false,
      cost: {},
      reason: STR.build.groundBesideLevel,
      moved: [],
      refused: [tile],
    });
    expect(builder.reshapeGround([tile], delta)).toBe(false);
  };

  it('refuses a raise beside each of them, and moves nothing', () => {
    for (const [name, stand] of Object.entries(levelPieces)) {
      const { map, builder } = grassWorld();
      stand(builder);
      expect(builder.holdsLevel(SIDE.x, SIDE.y), name).toBe(true);
      const before = [...tileLevels(map)];
      refusedBeside(builder, SIDE, 1);
      expect([...tileLevels(map)]).toEqual(before);
    }
  });

  it('refuses on each side of a works, and a lower as well', () => {
    const { map, builder } = grassWorld();
    map.groundLevel = new Uint8Array(SIZE * SIZE).fill(NO_LEVEL);
    for (let y = 15; y <= 22; y++) for (let x = 15; x <= 22; x++) map.groundLevel[y * SIZE + x] = 1;
    builder.placeBuilding(AT.x, AT.y, works.id);
    for (const side of [SIDE, { x: 21, y: 20 }, { x: 20, y: 19 }, { x: 20, y: 21 }])
      for (const delta of [1, -1] as const) refusedBeside(builder, side, delta);
    // a tile a corner away is no side
    expect(builder.checkGround([{ x: 19, y: 19 }], -1).ok).toBe(true);
  });

  it('refuses the tile a raise pulls along, not only the one asked for', () => {
    const { builder } = grassWorld();
    builder.placeBuilding(AT.x, AT.y, works.id);
    const far = { x: 18, y: 20 };
    expect(builder.reshapeGround([far], 1)).toBe(true);
    expect(builder.checkGround([far], 1)).toMatchObject({
      ok: false,
      reason: STR.build.groundBesideLevel,
      refused: [SIDE],
    });
  });

  it('lets the ground move beside a straight, a road, a platform and what stands anywhere', () => {
    const pieces: ((b: Builder) => void)[] = [
      (b) => void b.track.place(AT.x, AT.y, 'straight', 0),
      (b) => void b.placeRoad(AT.x, AT.y),
      (b) => void b.placeBuilding(AT.x, AT.y, platform.id),
      (b) => void b.placeDecor(AT.x, AT.y, pole.id, 0),
    ];
    for (const stand of pieces) {
      const { builder } = grassWorld();
      stand(builder);
      expect(builder.holdsLevel(SIDE.x, SIDE.y)).toBe(false);
      expect(builder.reshapeGround([SIDE], 1)).toBe(true);
    }
  });

  it('lets the ground move beside rail on a bed of its own', () => {
    const onPlatform = grassWorld();
    onPlatform.builder.placeBuilding(AT.x, AT.y, platform.id);
    onPlatform.builder.track.place(AT.x, AT.y, 'curve', 0);
    expect(onPlatform.builder.reshapeGround([SIDE], 1)).toBe(true);
    const dug = grassWorld();
    dug.builder.underground.dig(AT.x, AT.y, 0);
    dug.builder.track.place(AT.x, AT.y, 'curve', 0);
    expect(dug.builder.reshapeGround([SIDE], 1)).toBe(true);
  });
});
