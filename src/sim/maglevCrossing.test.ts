import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Dir } from '../engine/iso';
import { Rng } from '../engine/rng';
import { content } from '../data/content';
import { emptyMap } from '../world/mapgen';
import { Terrain } from '../world/tiles';
import { RegionState } from '../world/regions';
import { findPath, type PathSegment } from '../world/pathfinding';
import {
  TRACK_ITEMS,
  TrackGraph,
  itemKey,
  pieceCost,
  pieceFrame,
  portClass,
  type TrackClass,
  type TrackItem,
} from '../world/track';
import { planReclass } from '../world/reclass';
import { crossingFor } from '../ui/autoCrossing';
import { trackGroupOf, trackSlot } from '../ui/trackGroups';
import { AGE_ORDER, STR } from '../strings';
import { Builder } from './build';
import { Economy } from './economy';
import { Fleet } from './fleet';
import { Train } from './trains';
import { rules, DEFAULT_RULES } from './rules';
import { resetStationIds } from './stations';
import { Inventory } from '../gacha/inventory';
import { storeWith } from '../testing/storeFixtures';
import { sharedTiles } from '../testing/trafficScenario';
import { forAll, shrinkInt } from '../testing/property';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  resetStationIds(1);
});

const RAILS: TrackClass[] = ['narrow', 'branch', 'main', 'trunk'];
const SIZE = 40;

const crossingItem = (rail: TrackClass) => ({
  kind: 'crossing' as const,
  cls: 'maglev' as const,
  cls2: rail,
});

/** Rail runs E-W and the guideway N-S where `railEW`; the other way round otherwise. */
function lay(g: TrackGraph, rail: TrackClass, at: number, railEW: boolean, from = 2, to = 37) {
  for (let i = from; i <= to; i++) {
    if (i === at) continue;
    g.place(railEW ? i : at, railEW ? at : i, 'straight', railEW ? 1 : 0, rail);
    g.place(railEW ? at : i, railEW ? i : at, 'straight', railEW ? 0 : 1, 'maglev');
  }
  // the guideway lies on the axis the rail leaves free; rotation 0 has the first class N-S
  g.place(at, at, 'crossing', railEW ? 0 : 1, 'maglev', rail);
}

describe('the maglev crossing items', () => {
  it('crosses every rail line and no tube, the guideway first, each with a name of its own', () => {
    const made = TRACK_ITEMS.filter((i) => i.kind === 'crossing' && i.cls === 'maglev');
    expect(made.map((i) => i.cls2)).toEqual(['maglev', ...RAILS]);
    for (const rail of RAILS) {
      const it: TrackItem = crossingItem(rail);
      expect(trackGroupOf(it)).toBe('maglev');
      expect(STR.toolbar.trackDesc[itemKey(it) as keyof typeof STR.toolbar.trackDesc]).toBeTruthy();
    }
    const slots = TRACK_ITEMS.filter((i) => trackGroupOf(i) === 'maglev').map(trackSlot);
    expect(new Set(slots).size).toBe(slots.length);
    expect(Math.max(...slots)).toBeLessThan(trackSlot({ kind: 'switch3', cls: 'maglev' }));
  });

  it('is the piece a run lays where the two lines meet, whichever of them is laid second', () => {
    for (const rail of RAILS)
      for (const first of [rail, 'maglev' as const])
        for (const rot of [0, 1]) {
          const g = new TrackGraph(8, 8);
          g.place(3, 3, 'straight', (rot + 1) % 2, first);
          const run = first === rail ? 'maglev' : rail;
          const pick = crossingFor(run, rot, g.get(3, 3));
          if (!pick?.ok) throw new Error(`no crossing for ${run} over ${first}`);
          expect(pick.item).toEqual(crossingItem(rail));
          g.place(3, 3, 'crossing', pick.rot, pick.item.cls, pick.item.cls2);
          expect(portClass(g.get(3, 3)!, rot ? Dir.E : Dir.N)).toBe(run);
          expect(portClass(g.get(3, 3)!, rot ? Dir.N : Dir.E)).toBe(first);
          expect(pieceFrame(g.get(3, 3)!)).toBe(`track/crossing_maglev_${rail}_${pick.rot}`);
        }
  });
});

describe('random maglev crossing layouts', () => {
  it('keeps the lines apart, lets a path straight through, and stores and reads back', () => {
    forAll(
      (rng) => ({
        rail: RAILS[rng.int(0, RAILS.length - 1)],
        at: rng.int(6, 33),
        railEW: rng.chance(0.5),
      }),
      ({ rail, at, railEW }) => {
        const g = new TrackGraph(SIZE, SIZE);
        lay(g, rail, at, railEW);
        const key = (x: number, y: number) => y * g.w + x;
        for (const [line, ew] of [
          [rail, railEW],
          ['maglev', !railEW],
        ] as const) {
          const tile = (i: number) => (ew ? { x: i, y: at } : { x: at, y: i });
          const start = tile(2),
            end = tile(37);
          const reached = g.reach([key(start.x, start.y)]);
          expect(reached.size).toBe(36);
          for (let i = 2; i <= 37; i++) expect(reached.has(key(tile(i).x, tile(i).y))).toBe(true);
          const path = findPath(
            g,
            { ...start, in: ew ? Dir.W : Dir.N },
            (x, y) => x === end.x && y === end.y,
          );
          expect(path).not.toBeNull();
          for (const s of path!) {
            expect(ew ? s.y : s.x).toBe(at);
            expect(portClass(g.get(s.x, s.y)!, s.in)).toBe(line);
          }
        }
        const back = new TrackGraph(SIZE, SIZE);
        for (const t of g.tuples()) back.placeTuple(t);
        expect(back.tuples()).toEqual(g.tuples());
        // upgrading or downgrading the rail line keeps a crossing and the guideway
        for (const dir of ['up', 'down'] as const)
          for (const c of planReclass(g, [{ x: at, y: at }], dir).changes) {
            expect([c.kind, c.cls, c.rot]).toEqual(['crossing', 'maglev', g.get(at, at)!.rot]);
            expect(c.cls2).not.toBe(rail);
          }
      },
    );
  });
});

/** A builder on grass with the Magnetic Age open and nothing to pay. */
function builderWorld() {
  const map = emptyMap(4242, SIZE, SIZE, Terrain.Grass);
  const track = new TrackGraph(SIZE, SIZE);
  const economy = new Economy();
  economy.tier = AGE_ORDER.indexOf('magnetic');
  const { stores } = storeWith({ power: 1e6 });
  const builder = new Builder(map, new RegionState(map), track, economy, stores);
  builder.free = true;
  // the guideway feeds its sets from the grid
  stores.grid.add('power', 1000);
  return { map, track, economy, builder };
}

describe('building the crossing', () => {
  it('goes over a standing line, costs a guideway crossing, and keeps the wire', () => {
    for (const rail of RAILS) {
      const { builder, track } = builderWorld();
      const wires: string[] = [];
      builder.catenary = {
        supplyAt: (x: number, y: number) => (wires.includes(`${x},${y}`) ? 'catenary' : null),
        remove: () => wires.pop(),
      } as unknown as Builder['catenary'];
      expect(builder.placeTrack(5, 5, { kind: 'straight', cls: rail }, 1)).toBe(true);
      wires.push('5,5');
      const pick = crossingFor('maglev', 0, track.get(5, 5));
      if (!pick?.ok) throw new Error('no crossing');
      expect(builder.placeTrack(5, 5, pick.item, pick.rot)).toBe(true);
      expect(wires).toEqual(['5,5']);
      const p = track.get(5, 5)!;
      expect([p.cls, p.cls2]).toEqual(['maglev', rail]);
      expect(pieceCost('crossing', 'maglev', rail)).toEqual(
        pieceCost('crossing', 'maglev', 'maglev'),
      );
    }
  });

  it('does not join a neighbour of the wrong line on either axis', () => {
    const { builder } = builderWorld();
    builder.placeTrack(5, 4, { kind: 'straight', cls: 'branch' }, 0);
    expect(builder.checkTrack(5, 5, crossingItem('branch'), 0).reason).toBe(STR.build.gaugeBreak);
    expect(builder.checkTrack(5, 5, crossingItem('branch'), 1).ok).toBe(true);
  });
});

const loco = (id: string) => content.locomotives.find((d) => d.id === id)!;

/**
 * A rail train and a maglev set making for the crossing at (20,20) from `a` and `b` tiles off.
 * With `level`, a cutting two tiles short of it leaves the guideway no room to rise. A `rail` of
 * 'maglev' is a second guideway, which the first passes over.
 */
function meet(rail: TrackClass, a: number, b: number, level = false) {
  const { map, track, builder } = builderWorld();
  for (let i = 2; i <= 37; i++) {
    if (i === 20) continue;
    track.place(i, 20, 'straight', 1, rail);
    track.place(20, i, 'straight', 0, 'maglev');
  }
  track.place(20, 20, 'crossing', 0, 'maglev', rail);
  if (level) builder.underground.cut(20, 18, 0);
  const fleet = new Fleet(track, builder, map, new Inventory(), new Economy());
  const make = (def: string, uid: number, x: number, y: number, entry: Dir) => {
    const t = new Train([{ uid, def: loco(def), level: 0 }], def, uid);
    if (!t.spawnAt(track, x, y, entry)) throw new Error(`${def} cannot stand at ${x},${y}`);
    t.oil = t.coal = t.water = 1e6;
    const end = entry === Dir.W ? { x: 35, y } : { x, y: 35 };
    const path = findPath(track, { x, y, in: entry }, (px, py) => px === end.x && py === end.y);
    const own = t as unknown as {
      setPath(p: PathSegment[], m: typeof map, g: TrackGraph): void;
      trackVersion: number;
    };
    own.setPath(path!, map, track);
    own.trackVersion = track.version;
    t.state = 'moving';
    fleet.trains.push(t);
    return t;
  };
  return {
    track,
    fleet,
    trains: [
      make(rail === 'maglev' ? 'transrapid' : 'f7', 1, 20 - a, 20, Dir.W),
      make('transrapid', 2, 20, 20 - b, Dir.N),
    ],
  };
}

describe('two trains at the crossing', () => {
  const trial = (level: boolean, lines: readonly TrackClass[] = RAILS) => {
    let waited = 0;
    forAll(
      (rng: Rng) => ({
        rail: lines[rng.int(0, lines.length - 1)],
        a: rng.int(2, 14),
        // on the level the set starts short of the second guideway as well
        b: rng.int(level ? 5 : 2, 14),
      }),
      ({ rail, a, b }) => {
        const { fleet, trains } = meet(rail, a, b, level);
        const through = new Set<number>();
        for (let tick = 0; tick < 1800 && through.size < 2; tick++) {
          fleet.tick(0.05, tick / 20);
          expect(sharedTiles(trains, SIZE)).toEqual([]);
          for (const t of trains) {
            if (t.blockedTime > 0) waited++;
            const h = t.headTile;
            if (h && (h.x > 24 || h.y > 24)) through.add(t.id);
          }
        }
        expect(through.size).toBe(2);
      },
      {
        seeds: Array.from({ length: 24 }, (_, i) => i + 1),
        shrink: function* (c) {
          for (const a of shrinkInt(c.a, 2)) yield { ...c, a };
          for (const b of shrinkInt(c.b, level ? 5 : 2)) yield { ...c, b };
        },
      },
    );
    return waited;
  };

  // each case drives two trains for up to 90 game seconds
  it('never wait where the guideway has risen over the railway', () => {
    expect(trial(false)).toBe(0);
  }, 70_000);

  it('never wait where one guideway has risen over another', () => {
    expect(trial(false, ['maglev'])).toBe(0);
  }, 70_000);

  it('never have both on it where it stays on the level, and both get over', () => {
    const { fleet } = meet('branch', 8, 8, true);
    fleet.traffic.rebuildSections();
    expect(fleet.traffic.sectionOf(20, 20)).toBeLessThan(0);
    // some pairs met there, so it was the crossing's section that kept them apart
    expect(trial(true)).toBeGreaterThan(0);
  }, 70_000);
});
