import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Dir } from '../engine/iso';
import { locoDef } from '../gacha/items';
import { straightBore } from '../testing/bores';
import { simWorld, station, type SimWorld } from '../testing/simWorld';
import { sharedTiles } from '../testing/trafficScenario';
import { ABOVE, isAbove, levelOf, surfaceY, type BorePiece } from '../world/below';
import { minRise, rampLength } from '../world/clearance';
import { findPath, type PathSegment } from '../world/pathfinding';
import { TRACK_CLASSES, type TrackClass, type TrackGraph } from '../world/track';
import { DEFAULT_RULES, rules } from './rules';
import { Train } from './trains';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  rules.narrowUnlocked = 1 as never;
  rules.needsMul = 0;
});

const ROW = 20;
const GDT = 0.05;
const ENGINES: Record<TrackClass, string[]> = {
  narrow: ['mav490', 'nklj_aeg'],
  branch: ['mallard', 'gg1'],
  main: ['f7', 'taurus'],
  trunk: ['big_boy', 'tgv'],
  maglev: ['transrapid'],
  hyperloop: ['hyperloop_pod'],
};
const START = 14,
  END_X = 56;

function world() {
  const w = simWorld({ terrain: 'grass', size: 64 });
  for (let i = 0; i < w.regions.unlocked.length; i++) w.regions.own(i);
  w.economy.tier = 5;
  w.builder.free = true;
  w.fleet.powered = () => true;
  w.fleet.onGrid = () => true;
  w.builder.busy = (x, y) => w.fleet.occupied(x, y, -1);
  return w;
}
const least = (cls: TrackClass, high = 9, x = START) =>
  straightBore(x, ROW, Dir.E, rampLength(cls, minRise(cls)) * 2 + high, cls);

function lay(w: SimWorld, x: number, y: number, cls: TrackClass, rot: number) {
  if (!w.builder.placeTrack(x, y, { kind: 'straight', cls }, rot))
    throw new Error(`no ${cls} at ${x},${y}`);
}
/** A surface line onto a bridge and off it, x 4 to END_X. */
function line(w: SimWorld, cls: TrackClass, high = 9) {
  const bore = least(cls, high),
    end = START + bore.path.length;
  if (cls === 'hyperloop') station(w, 'tube_terminal', 6, ROW);
  for (let x = 4; x < START; x++) if (!w.track.has(x, ROW)) lay(w, x, ROW, cls, 1);
  expect(w.builder.checkBore(bore.path, cls, 'over').reason, cls).toBeUndefined();
  expect(w.builder.placeBore(bore.path, cls, 'over')).toBe(true);
  for (let x = end; x <= END_X; x++) lay(w, x, ROW, cls, 1);
  return { bore, end, ramp: rampLength(cls, minRise(cls)) };
}
let uid = 1;
/** A train of one engine, stood on (x, y) and sent off to `end`. */
function send(
  w: SimWorld,
  def: string,
  x: number,
  y: number,
  entry: Dir,
  end: { x: number; y: number },
) {
  const id = uid++;
  const t = new Train([{ uid: id, def: locoDef(def), level: 1 }], def, id);
  expect(t.spawnAt(w.track, x, y, entry), def).toBe(true);
  t.coal = t.water = t.oil = 1e6;
  t.battery = 0;
  const path = findPath(w.track, { x, y, in: entry }, (px, py) => px === end.x && py === end.y);
  const own = t as unknown as {
    setPath(p: PathSegment[], m: unknown, g: TrackGraph, b: unknown): void;
    trackVersion: number;
  };
  own.setPath(path!, w.map, w.track, w.builder);
  own.trackVersion = w.track.version;
  t.state = 'moving';
  w.fleet.trains.push(t);
  return t;
}
const tick = (w: SimWorld) => {
  w.stores.grid.add('power', 100);
  w.fleet.tick(GDT, (w.clock.time += GDT));
};
const wire = (w: SimWorld) => {
  for (let x = 4; x <= END_X; x++)
    if (w.track.has(x, ROW)) {
      expect(w.builder.checkSupply(x, ROW, 'catenary').reason, `${x}`).toBeUndefined();
      w.catenary.set(x, ROW, 'catenary');
    }
};
const electricRail = (def: string, cls: TrackClass) =>
  locoDef(def).type === 'electric' && cls !== 'maglev' && cls !== 'hyperloop';

describe('a bridge for every line, with trains on it', () => {
  it('carries each over a railway that runs at the same time, and neither waits', () => {
    for (const cls of TRACK_CLASSES)
      for (const def of ENGINES[cls]) {
        let together = 0;
        // the train below sets off at several moments, so that the two are there at once in one
        for (const lead of [1, 4, 8, 12]) {
          const w = world(),
            x = START + rampLength(cls, minRise(cls)) + 4;
          for (let y = 2; y <= 44; y++) lay(w, x, y, 'branch', 0);
          const { end, ramp } = line(w, cls);
          if (electricRail(def, cls)) wire(w);
          const over = send(w, def, 9, ROW, Dir.W, { x: 52, y: ROW });
          // the train below sets off as the one above reaches the crossing
          for (let n = 0; n < 3000 && over.headTile!.x < x - lead; n++) tick(w);
          const under = send(w, 'mallard', x, ROW - 3, Dir.N, { x, y: 40 });
          let high = 0;
          for (let n = 0; n < 3000 && over.headTile!.x < 50; n++) {
            tick(w);
            const h = over.headTile!;
            expect(isAbove(h.y), `${def} ${h.x}`).toBe(h.x >= START + ramp && h.x < end - ramp);
            if (over.levelAt(0) > 0) high++;
            expect(under.levelAt(0)).toBe(0);
            expect(over.state, `${cls} ${def} at ${h.x}`).toBe('moving');
            expect(sharedTiles([over, under], w.map.w), `${def} ${n}`).toEqual([]);
            expect(over.blocked, def).toBe(false);
            expect(under.blocked, def).toBe(false);
            const a = over.occupancyKeys(w.map.w).includes((ROW + ABOVE) * w.map.w + x),
              b = under.occupancyKeys(w.map.w).includes(ROW * w.map.w + x);
            if (a && b) together++;
          }
          expect(over.headTile!.x, `${cls} ${def}`).toBeGreaterThanOrEqual(50);
          expect(high).toBeGreaterThan(0);
        }
        expect(together, `${cls} ${def} met`).toBeGreaterThan(0);
      }
  }, 90_000);

  it('runs a train round a curve on the high part', () => {
    for (const cls of ['narrow', 'branch', 'maglev'] as const) {
      const w = world(),
        before = rampLength(cls) + 1,
        c = 8 + before,
        n = cls === 'narrow' ? 1 : cls === 'branch' ? 2 : 5;
      const path: BorePiece[] = [
        ...straightBore(8, 10, Dir.E, before, cls).path,
        [c, 10, 2, 'curve'],
        ...straightBore(c + n - 1, 10 + n, Dir.S, before, cls).path,
      ];
      for (let x = 4; x < 8; x++) lay(w, x, 10, cls, 1);
      expect(w.builder.checkBore(path, cls, 'over').reason, cls).toBeUndefined();
      expect(w.builder.placeBore(path, cls, 'over')).toBe(true);
      const last = path[path.length - 1];
      const t = send(w, ENGINES[cls][0], 6, 10, Dir.W, { x: last[0], y: last[1] });
      const seen = new Set<number>();
      for (let i = 0; i < 3000 && surfaceY(t.headTile!.y) < last[1] - 1; i++) {
        tick(w);
        seen.add(t.levelAt(0));
        expect(t.state, cls).toBe('moving');
      }
      expect([...seen].sort()).toEqual([0, 1]);
    }
  }, 60_000);

  it('runs trains on the ground, a bridge and a second bridge at one place', () => {
    const w = world();
    const x = START + rampLength('branch') + 4;
    line(w, 'branch');
    // under both: a line beside where the second bridge's high part passes
    for (let y = 2; y <= 44; y++) if (y !== ROW) lay(w, x + 4, y, 'branch', 0);
    lay(w, x + 4, ROW, 'branch', 0);
    const ramp = rampLength('branch', 8),
      cross = straightBore(x, ROW - ramp - 4, Dir.S, ramp * 2 + 9, 'branch').path;
    expect(w.builder.checkBore(cross, 'branch', 'over')).toMatchObject({ tier: 2, rise: 8 });
    expect(w.builder.placeBore(cross, 'branch', 'over')).toBe(true);
    for (let y = 2; y < cross[0][1]; y++) lay(w, x, y, 'branch', 0);
    for (let y = cross[cross.length - 1][1] + 1; y <= 56; y++) lay(w, x, y, 'branch', 0);
    const first = send(w, 'mallard', 9, ROW, Dir.W, { x: 52, y: ROW }),
      second = send(w, 'f7', x, 2, Dir.N, { x, y: 52 }),
      levels = [new Set<number>(), new Set<number>()];
    for (let n = 0; n < 2000; n++) {
      tick(w);
      levels[0].add(first.levelAt(0));
      levels[1].add(second.levelAt(0));
      expect(sharedTiles([first, second], w.map.w)).toEqual([]);
      expect(first.blocked || second.blocked).toBe(false);
    }
    expect([...levels[0]].sort()).toEqual([0, 1]);
    expect([...levels[1]].sort()).toEqual([0, 2]);
  }, 60_000);

  it('is not taken up with a train standing on it, and is read back from a save with it', () => {
    for (const cls of TRACK_CLASSES) {
      const w = world(),
        def = ENGINES[cls][0],
        { bore, ramp } = line(w, cls);
      const t = send(w, def, 9, ROW, Dir.W, { x: 52, y: ROW });
      for (let n = 0; n < 3000 && !(t.levelAt(0) > 0 && t.headTile!.x > START + ramp + 2); n++)
        tick(w);
      expect(t.levelAt(0), cls).toBe(1);
      // a paused game: nothing ticks from here on
      t.speed = 0;
      expect(w.builder.removeTrack(START, ROW), cls).toBe(false);
      expect(w.builder.removeBore(START, ROW)).toBe(false);
      expect(w.builder.removeBore(t.headTile!.x, t.headTile!.y)).toBe(false);
      const saved = JSON.parse(JSON.stringify(t.toJSON())) as ReturnType<Train['toJSON']>,
        next = world();
      for (const tuple of w.track.tuples()) next.track.placeTuple(tuple);
      next.builder.loadBores(JSON.parse(JSON.stringify(w.builder.boresToJSON())));
      expect(next.builder.boresToJSON()[0].path).toEqual(bore.path);
      const back = Train.fromJSON(saved, next.track);
      expect(back.levelAt(0), cls).toBe(1);
      expect([...back.occupancyKeys(next.map.w)].sort()).toEqual(
        [...t.occupancyKeys(w.map.w)].sort(),
      );
      expect(
        back.occupancyKeys(next.map.w).map((k) => levelOf(Math.floor(k / next.map.w))),
      ).toContain(1);
      expect(surfaceY(back.headTile!.y)).toBe(ROW);
    }
  }, 60_000);
});
