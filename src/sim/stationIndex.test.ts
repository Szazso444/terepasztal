// The Builder looks stations up in indexes; a search of the list from its start is the oracle they
// must agree with, whatever writes the list and however often a station moves or turns.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { emptyMap } from '../world/mapgen';
import { Terrain } from '../world/tiles';
import { RegionState } from '../world/regions';
import { TrackGraph } from '../world/track';
import { Rng } from '../engine/rng';
import { content } from '../data/content';
import { storeWith } from '../testing/storeFixtures';
import { Builder } from './build';
import { Economy } from './economy';
import { jettyTiles } from './harbour';
import { Station } from './stations';

const SIZE = 24;
const DEFS = content.stations.defs.map((d) => d.id);
const HARBOURS = content.stations.defs.filter((d) => d.jetty).map((d) => d.id);

function builder() {
  const map = emptyMap(4242, SIZE, SIZE, Terrain.Grass);
  const track = new TrackGraph(SIZE, SIZE);
  return new Builder(map, new RegionState(map), track, new Economy(), storeWith({}).stores);
}

/** A station of any kind anywhere, sometimes with an id another one has. */
function any(rng: Rng): Station {
  const def = rng.chance(0.3) && HARBOURS.length ? rng.pick(HARBOURS) : rng.pick(DEFS);
  const s = new Station(
    def,
    rng.int(-2, SIZE),
    rng.int(-2, SIZE),
    undefined,
    rng.chance(0.3) ? rng.int(1, 8) : undefined,
  );
  s.rot = rng.int(0, 3);
  return s;
}

const oracle = {
  byId: (list: Station[], id: number) => list.find((s) => s.id === id),
  at: (list: Station[], x: number, y: number) => list.find((s) => s.covers(x, y)),
  jetty: (list: Station[], x: number, y: number) =>
    list.find(
      (s) => s.def.jetty && jettyTiles(s.def, s.x, s.y, s.rot).some((t) => t.x === x && t.y === y),
    ),
};

function agree(b: Builder, rng: Rng, step: string) {
  const list = b.stations;
  const tiles: [number, number][] = [
    [rng.int(-4, SIZE + 4), rng.int(-4, SIZE + 4)],
    [rng.int(0, SIZE) + rng.pick([0, 0.25, 0.5]), rng.int(0, SIZE) + rng.pick([0, 0.75])],
  ];
  for (const s of list.length ? [rng.pick(list), rng.pick(list)] : []) {
    tiles.push([s.x, s.y], [s.x + s.w - 1, s.y + s.h - 1], [s.x + s.w, s.y]);
    for (const t of jettyTiles(s.def, s.x, s.y, s.rot)) tiles.push([t.x, t.y]);
  }
  for (const [x, y] of tiles) {
    expect(b.stationAt(x, y), `${step}: stationAt ${x},${y}`).toBe(oracle.at(list, x, y));
    expect(b.jettyAt(x, y), `${step}: jettyAt ${x},${y}`).toBe(oracle.jetty(list, x, y));
  }
  for (const id of [...list.map((s) => s.id), -1, 0, 10_000])
    expect(b.stationById(id), `${step}: stationById ${id}`).toBe(oracle.byId(list, id));
}

describe('station look-ups', () => {
  afterEach(() => vi.restoreAllMocks());

  it('agree with a search of the list through any writes, moves and turns', () => {
    expect(HARBOURS, 'premise: a def with a jetty').not.toEqual([]);
    for (let seed = 0; seed < 40; seed++) {
      const rng = new Rng(seed);
      const b = builder();
      const list = b.stations;
      const spot = () => rng.int(0, Math.max(0, list.length - 1));
      const writes: Record<string, () => void> = {
        push: () => void list.push(any(rng)),
        pushTwo: () => void list.push(any(rng), any(rng)),
        unshift: () => void list.unshift(any(rng)),
        pop: () => void list.pop(),
        shift: () => void list.shift(),
        remove: () => void list.splice(spot(), 1),
        insert: () => void list.splice(spot(), 0, any(rng)),
        replace: () => void list.splice(spot(), 1, any(rng)),
        reload: () => void list.splice(0, list.length, any(rng), any(rng)),
        reverse: () => void list.reverse(),
        sort: () => void list.sort((p, q) => p.x - q.x || p.id - q.id),
        cut: () => void (list.length = Math.floor(list.length / 2)),
        clear: () => void (list.length = 0),
        move: () => {
          if (list.length) list[spot()].x += rng.int(-2, 2);
        },
        drop: () => {
          if (list.length) list[spot()].y += rng.int(-2, 2);
        },
        turn: () => {
          if (list.length) list[spot()].rot = rng.int(0, 3);
        },
        swapOneForOne: () => {
          list.pop();
          list.push(any(rng));
        },
      };
      const names = Object.keys(writes).filter((n) => n !== 'clear');
      for (let i = 0; i < 150; i++) {
        const name = rng.chance(0.02) ? 'clear' : rng.chance(0.4) ? 'push' : rng.pick(names);
        writes[name]();
        agree(b, rng, `seed ${seed} step ${i} ${name}`);
      }
    }
  });

  it('keep the list a plain array', () => {
    const b = builder();
    b.stations.push(new Station('quarry', 1, 1));
    expect(Array.isArray(b.stations)).toBe(true);
    expect(Object.keys(b.stations)).toEqual(['0']);
    expect(b.stations.filter(() => true).constructor).toBe(Array);
  });

  it('look at no station once the index stands', () => {
    const b = builder();
    for (let i = 0; i < 100; i++) b.stations.push(new Station('quarry', 2 * (i % 10), 2 * i));
    const last = b.stations[99];
    b.stationAt(0, 0);
    b.jettyAt(0, 0);
    b.stationById(last.id);
    // every way of looking at a station's place goes through these
    const covers = vi.spyOn(Station.prototype, 'covers');
    const x = vi.spyOn(Station.prototype, 'x', 'get');
    for (let i = 0; i < 1000; i++) {
      expect(b.stationById(last.id)).toBe(last);
      expect(b.stationAt(last.x, last.y)).toBe(last);
      b.jettyAt(i % 30, i % 7);
    }
    // the only reads are this test's own, one per turn of the loop
    expect(covers).not.toHaveBeenCalled();
    expect(x).toHaveBeenCalledTimes(1000);
  });
});
