import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Dir } from '../engine/iso';
import { locoDef } from '../gacha/items';
import { straightBore } from '../testing/bores';
import { simWorld, station, type SimWorld } from '../testing/simWorld';
import { STR } from '../strings';
import { BELOW, type BorePiece } from '../world/below';
import { rampLength } from '../world/clearance';
import { findPath, type PathSegment } from '../world/pathfinding';
import { TRACK_CLASSES, type TrackClass, type TrackGraph } from '../world/track';
import { Commands } from './commands';
import { DEFAULT_RULES, rules } from './rules';
import { Train } from './trains';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  rules.narrowUnlocked = 1 as never;
});

const ROW = 20;
const GDT = 0.05;
/** the engines that try each line, an electric one where the line has any */
const ENGINES: Record<TrackClass, string[]> = {
  narrow: ['mav490', 'nklj_aeg'],
  branch: ['mallard', 'gg1'],
  main: ['f7', 'taurus'],
  trunk: ['big_boy', 'tgv'],
  maglev: ['transrapid'],
  hyperloop: ['hyperloop_pod'],
};

function world() {
  const w = simWorld({ terrain: 'grass', size: 64 });
  for (let i = 0; i < w.regions.unlocked.length; i++) w.regions.own(i);
  w.economy.tier = 5;
  w.builder.free = true;
  return w;
}
/** The least tunnel of `cls` with five tiles below, from (x, ROW) eastwards. */
const least = (cls: TrackClass, x = 14) =>
  straightBore(x, ROW, Dir.E, rampLength(cls) * 2 + 5, cls);

/** A surface line into a tunnel and out of it, x 4 to 56. */
function line(w: SimWorld, cls: TrackClass) {
  const bore = least(cls),
    end = 14 + bore.path.length;
  const lay = (x: number) => {
    if (!w.builder.placeTrack(x, ROW, { kind: 'straight', cls }, 1))
      throw new Error(
        `no ${cls} at ${x}: ${w.builder.checkTrack(x, ROW, { kind: 'straight', cls }, 1).reason}`,
      );
  };
  // the tube is fed by a terminal standing on it
  if (cls === 'hyperloop') station(w, 'tube_terminal', 6, ROW);
  for (let x = 4; x < 14; x++) if (!w.track.has(x, ROW)) lay(x);
  expect(w.builder.checkBore(bore.path, cls).reason).toBeUndefined();
  expect(w.builder.placeBore(bore.path, cls)).toBe(true);
  for (let x = end; x <= 56; x++) lay(x);
  return { end, ramp: rampLength(cls) };
}

function send(w: SimWorld, def: string, x: number, to: number) {
  const t = new Train([{ uid: 1, def: locoDef(def), level: 1 }], def, 1);
  expect(t.spawnAt(w.track, x, ROW, Dir.W), def).toBe(true);
  t.coal = t.water = t.oil = 1e6;
  const path = findPath(w.track, { x, y: ROW, in: Dir.W }, (px, py) => px === to && py === ROW);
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

describe('a tunnel for every line', () => {
  it('is checked, built with the ramps of its line, and taken up whole', () => {
    for (const cls of TRACK_CLASSES) {
      const w = world(),
        ramp = rampLength(cls),
        path = least(cls).path;
      expect(w.builder.checkBore(path.slice(0, ramp * 2), cls).reason).toBe(STR.build.boreShort(1));
      expect(w.builder.placeBore(path, cls)).toBe(true);
      expect(w.builder.bores[0]).toMatchObject({ way: 'under', ramp });
      expect(w.track.get(14 + ramp, ROW)).toBeUndefined();
      expect(w.track.get(14 + ramp, ROW + BELOW)?.bore).toBe('under');
      expect(w.builder.removeTrack(14, ROW)).toBe(true);
      expect(w.track.pieces.size).toBe(0);
    }
  });

  it('turns below as its line does, as often as asked', () => {
    const w = world();
    // east, a turn to the south, a turn back to the east
    const before = rampLength('branch') + 1,
      /** the column the first curve starts on */
      c = 8 + before;
    const path: BorePiece[] = [
      ...straightBore(8, 10, Dir.E, before, 'branch').path,
      [c, 10, 2, 'curve'],
      [c + 1, 12, 0, 'straight'],
      [c + 1, 13, 0, 'curve'],
      ...straightBore(c + 3, 14, Dir.E, before, 'branch').path,
    ];
    expect(w.builder.checkBore(path, 'branch').reason).toBeUndefined();
    expect(w.builder.placeBore(path, 'branch')).toBe(true);
  });

  it('carries a train of every line through, its wire and current with it', () => {
    for (const cls of TRACK_CLASSES)
      for (const def of ENGINES[cls]) {
        const w = world(),
          { end, ramp } = line(w, cls);
        const electric = locoDef(def).type === 'electric';
        // wire on everything that can be pointed at: the ground and the ramps
        if (electric && cls !== 'maglev' && cls !== 'hyperloop')
          for (let x = 4; x <= 56; x++)
            if (w.track.has(x, ROW)) {
              expect(w.builder.checkSupply(x, ROW, 'catenary').reason, `${x}`).toBeUndefined();
              w.catenary.set(x, ROW, 'catenary');
            }
        w.fleet.powered = () => true;
        w.fleet.onGrid = () => true;
        const t = send(w, def, 9, 52);
        t.battery = 0;
        let below = 0,
          last = t.headPos!;
        for (let n = 0; n < 3000 && t.headTile!.x < 50; n++) {
          w.stores.grid.add('power', 100);
          w.fleet.tick(GDT, (w.clock.time += GDT));
          const head = t.headPos!;
          expect(Math.hypot(head.x - last.x, head.y - last.y)).toBeLessThan(t.speed * GDT + 0.3);
          last = head;
          const h = t.headTile!;
          expect(t.headBelow, `${cls} ${def} ${h.x}`).toBe(h.x >= 14 + ramp && h.x < end - ramp);
          if (t.headBelow) below++;
          expect(t.state, `${cls} ${def} at ${h.x}`).toBe('moving');
        }
        expect(t.headTile!.x, `${cls} ${def}`).toBeGreaterThanOrEqual(50);
        expect(below).toBeGreaterThan(0);
      }
  }, 60_000);

  it('wears as its line does, keeps that in a save and an undo, and is mended from a ramp', () => {
    const w = world();
    const bore = least('branch');
    expect(w.builder.placeBore(bore.path, 'branch')).toBe(true);
    w.builder.free = false;
    const deep = { x: 14 + rampLength('branch') + 1, y: ROW + BELOW };
    w.builder.wear.hit(deep.x, deep.y, Dir.W, 5000);
    const health = w.track.get(deep.x, deep.y)!.wear.health;
    expect(health).toBeLessThan(1);
    const saved = w.builder.boresToJSON();
    const back = world();
    back.builder.loadBores(JSON.parse(JSON.stringify(saved)));
    expect(back.track.get(deep.x, deep.y)!.wear.health).toBeCloseTo(health);
    const commands = new Commands(w);
    commands.act(() => w.builder.removeTrack(14, ROW));
    expect(commands.history.undo()).toEqual({ ok: true });
    expect(w.track.get(deep.x, deep.y)!.wear.health).toBeCloseTo(health);
    expect(w.builder.boresToJSON()).toEqual(saved);
    w.builder.free = true;
    expect(w.builder.checkRepair([{ x: 14, y: ROW }]).pieces).toHaveLength(1);
    expect(w.builder.repairTrack([{ x: 14, y: ROW }])).toBe(true);
    expect(w.track.get(deep.x, deep.y)!.wear.health).toBe(1);
  });

  it('gives back no more than it cost, whatever the build cost is tuned to', () => {
    for (const mul of [0.2, 1, 2])
      for (const cls of TRACK_CLASSES) {
        const w = world();
        w.builder.free = false;
        rules.buildCostMul = mul;
        const bore = least(cls);
        const cost = w.builder.checkBore(bore.path, cls).cost;
        w.builder.free = true;
        w.builder.placeBore(bore.path, cls);
        w.builder.free = false;
        for (const [id, n] of Object.entries(w.builder.boreRefund(w.builder.bores[0])))
          expect(n, `${cls} ${mul} ${id}`).toBeLessThanOrEqual(cost[id]);
      }
  });
});
