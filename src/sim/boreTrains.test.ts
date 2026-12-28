import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Dir } from '../engine/iso';
import { straightBore } from '../testing/bores';
import { simWorld, station, type SimWorld } from '../testing/simWorld';
import { sharedTiles } from '../testing/trafficScenario';
import { locoDef } from '../gacha/items';
import { BELOW } from '../world/below';
import { findPath, type PathSegment } from '../world/pathfinding';
import type { TrackGraph, TrackItem } from '../world/track';
import { expandSave, grownFrame } from './expand';
import { DEFAULT_RULES, rules } from './rules';
import type { SaveGame } from './save';
import { Train } from './trains';
import { tubeLive } from './tube';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  rules.needsMul = 0;
});

const ROW = 20;
const GDT = 0.05;
const TUBE: TrackItem = { kind: 'straight', cls: 'hyperloop' };
/** the bore's first column, its length and the columns of its line below */
const FROM = 14,
  LONG = 19;
const FIRST_UNDER = FROM + 6,
  LAST_UNDER = FROM + LONG - 7;

/** A tube from a terminal at x 4 to one at x 44, diving from x 14 to x 32. */
function world() {
  const w = simWorld({ terrain: 'grass', size: 64 });
  w.builder.free = true;
  w.stores.grid.add('power', 1e4);
  const west = station(w, 'tube_terminal', 4, ROW);
  const east = station(w, 'tube_terminal', 44, ROW);
  const laid = (x: number) => {
    if (!w.builder.placeTrack(x, ROW, TUBE, 1))
      throw new Error(`no tube at ${x}: ${w.builder.checkTrack(x, ROW, TUBE, 1).reason}`);
  };
  for (let x = 3; x < FROM; x++) if (!w.track.has(x, ROW)) laid(x);
  expect(w.builder.placeBore(straightBore(FROM, ROW, Dir.E, LONG).path, 'hyperloop')).toBe(true);
  for (let x = FROM + LONG; x <= 48; x++) if (!w.track.has(x, ROW)) laid(x);
  w.fleet.onGrid = () => true;
  w.builder.busy = (x, y) => w.fleet.occupied(x, y, -1);
  const uid = (id: string) => w.inventory.add(id, 0).uid;
  const pod = w.fleet.create(
    [uid('hyperloop_pod')],
    [uid('hyperloop_car'), uid('hyperloop_car'), uid('hyperloop_freight')],
    [west.id, east.id],
    undefined,
    'schedule',
    west.id,
  );
  if (typeof pod === 'string') throw new Error(pod);
  return { ...w, west, east, pod };
}
const tick = (w: SimWorld) => w.fleet.tick(GDT, (w.clock.time += GDT));

/** A train of one engine, stood on (x, y) and sent off to `end`. */
function driven(
  w: SimWorld,
  def: string,
  uid: number,
  x: number,
  y: number,
  entry: Dir,
  end: { x: number; y: number },
) {
  const t = new Train([{ uid, def: locoDef(def), level: 1 }], def, uid);
  if (!t.spawnAt(w.track, x, y, entry)) throw new Error(`${def} cannot stand at ${x},${y}`);
  t.oil = t.coal = t.water = 1e6;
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

/** Each column a train holds, with whether it holds it below. */
function held(w: SimWorld, t: Train) {
  return t.occupancyKeys(w.map.w).map((k) => {
    // a key left of the map reads as the far end of the row before
    const x = k % w.map.w,
      y = Math.floor(k / w.map.w);
    return { x, below: y >= BELOW };
  });
}

describe('a pod through a stretch below', () => {
  it('crosses both mouths with unbroken place and length, and every tile on its level', () => {
    const w = world();
    const t = w.pod;
    let last = t.headPos!;
    let longest = 0,
      below = 0,
      above = 0;
    const seen = new Set<number>();
    for (let n = 0; n < 4000 && !(t.atStation === w.east && n > 100); n++) {
      tick(w);
      const head = t.headPos!;
      // a turn at a terminal jumps to the other end: only a run is judged
      if (t.speed > 0.5) {
        expect(Math.hypot(head.x - last.x, head.y - last.y)).toBeLessThan(t.speed * GDT + 0.3);
        expect(head.y).toBeCloseTo(ROW);
      }
      last = head;
      const keys = held(w, t);
      for (const k of keys) {
        expect(k.below, `column ${k.x}`).toBe(k.x >= FIRST_UNDER && k.x <= LAST_UNDER);
        seen.add(k.x);
      }
      // one run of tiles, none missing in the middle
      // behind the shed of the west terminal the pod reaches off the map: not judged
      const xs = keys.map((k) => k.x).filter((x) => x < 56);
      expect(xs.length).toBe(Math.max(...xs) - Math.min(...xs) + 1);
      longest = Math.max(longest, xs.length);
      t.poses.forEach((p, i) => {
        const under = Math.floor(p.x + 0.5) >= FIRST_UNDER && Math.floor(p.x + 0.5) <= LAST_UNDER;
        expect(t.belowAt(i)).toBe(under);
        if (under) below++;
        else above++;
      });
      expect(t.headBelow).toBe(
        Math.floor(head.x + 0.5) >= FIRST_UNDER && Math.floor(head.x + 0.5) <= LAST_UNDER,
      );
      expect(t.state).not.toBe('stranded');
    }
    expect(t.atStation).toBe(w.east);
    for (let x = 8; x <= 43; x++) expect(seen.has(x), `column ${x}`).toBe(true);
    expect(longest).toBeLessThanOrEqual(Math.ceil(t.length) + 2);
    expect(below).toBeGreaterThan(0);
    expect(above).toBeGreaterThan(0);
  }, 30_000);

  it('takes no notice of the weather while it is below', () => {
    const speeds = { above: new Set<number>(), below: new Set<number>() };
    const w = world();
    // the surface at half speed, the level below as on a clear day
    for (let n = 0; n < 4000 && !(w.pod.atStation === w.east && n > 100); n++) {
      const was = w.pod.headBelow;
      w.fleet.tick(GDT, (w.clock.time += GDT), 0.5, undefined, 1);
      // the tick that takes it through a mouth is judged on neither side
      if (w.pod.state === 'moving' && w.pod.freeSpeed && was === w.pod.headBelow)
        speeds[w.pod.headBelow ? 'below' : 'above'].add(
          Math.round((w.pod.freeSpeed / w.pod.maxSpeed) * 100) / 100,
        );
    }
    expect([...speeds.above]).toContain(0.5);
    expect(Math.max(...speeds.above)).toBe(0.5);
    expect([...speeds.below]).toContain(1);
    expect(Math.min(...speeds.below)).toBe(1);
  }, 30_000);

  it('gets current below from a terminal on the line', () => {
    const w = world();
    const on = (x: number) => x < 10;
    expect(tubeLive(w.track, w.builder.stations, 23, ROW + BELOW, on)).toBe(true);
    expect(tubeLive(w.track, w.builder.stations, 40, ROW, on)).toBe(true);
  });

  it('is not taken up while the pod is in it', () => {
    const w = world();
    for (let n = 0; n < 3000 && !w.pod.headBelow; n++) tick(w);
    expect(w.pod.headBelow).toBe(true);
    expect(w.builder.removeBore(FROM, ROW)).toBe(false);
    expect(w.builder.removeTrack(FROM, ROW)).toBe(false);
    expect(w.track.get(FROM, ROW)).toBeDefined();
    expect(w.fleet.trainOn([{ x: w.pod.headTile!.x, y: w.pod.headTile!.y }])).toBe(w.pod);
  });

  it('never waits for a train that crosses over it, or keeps one waiting', () => {
    const x = 23;
    let together = 0;
    for (const off of [2, 5, 9, 13]) {
      const w = world();
      for (let y = 2; y <= 44; y++)
        expect(w.builder.placeTrack(x, y, { kind: 'straight', cls: 'branch' }, 0)).toBe(true);
      // the pod runs on until it is below, then the train sets off over it
      for (let n = 0; n < 3000 && !w.pod.headBelow; n++) tick(w);
      const rail = driven(w, 'f7', 99, x, ROW - off, Dir.N, { x, y: 40 });
      for (let n = 0; n < 600; n++) {
        tick(w);
        expect(sharedTiles([w.pod, rail], w.map.w), `${off} ${n}`).toEqual([]);
        expect(rail.blocked, `rail ${off} ${n}`).toBe(false);
        expect(w.pod.blocked, `pod ${off} ${n}`).toBe(false);
        const above = rail.occupancyKeys(w.map.w).includes(ROW * w.map.w + x),
          under = w.pod.occupancyKeys(w.map.w).includes((ROW + BELOW) * w.map.w + x);
        if (above && under) together++;
      }
      expect(rail.headPos!.y).toBeGreaterThan(ROW + 3);
    }
    expect(together).toBeGreaterThan(0);
  }, 60_000);

  it('is read back from a save in a mouth, also after the map has grown', () => {
    const w = world();
    for (let n = 0; n < 3000 && !w.pod.headBelow; n++) tick(w);
    expect(w.pod.headBelow && !w.pod.belowAt(w.pod.poses.length - 1)).toBe(true);
    const was = JSON.parse(JSON.stringify(w.pod.toJSON())) as ReturnType<Train['toJSON']>;
    const bores = w.builder.boresToJSON();
    const save = {
      world: { kind: 'generated', seed: 1, params: { w: 64, h: 64 } },
      track: w.track.tuples(),
      stations: [],
      trains: [JSON.parse(JSON.stringify(was))],
      bores,
      camera: { x: 0, y: 0 },
    } as unknown as SaveGame;
    for (const ring of [0, 1]) {
      const grown = ring ? expandSave(structuredClone(save), ring) : save;
      const d = (grownFrame({ w: 64, h: 64 }, ring).w - 64) / 2;
      const next = simWorld({ terrain: 'grass', size: 64 + 2 * d });
      for (const t of grown.track) next.track.placeTuple(t);
      next.builder.loadBores(grown.bores);
      const back = Train.fromJSON(grown.trains[0] as typeof was, next.track);
      expect(back.headBelow).toBe(true);
      expect(back.length).toBe(w.pod.length);
      const moved = w.pod.occupancyKeys(w.map.w).map((k) => {
        const x = (k % w.map.w) + d,
          y = Math.floor(k / w.map.w) + d;
        return y * next.map.w + x;
      });
      expect([...back.occupancyKeys(next.map.w)].sort()).toEqual(moved.sort());
      expect(back.poses.map((_, i) => back.belowAt(i))).toEqual(
        w.pod.poses.map((_, i) => w.pod.belowAt(i)),
      );
    }
  }, 30_000);
});
