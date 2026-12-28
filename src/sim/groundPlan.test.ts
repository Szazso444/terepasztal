import { beforeEach, describe, expect, it, vi } from 'vitest';
import { simWorld, type SimWorld } from '../testing/simWorld';
import { Dir } from '../engine/iso';
import { STR } from '../strings';
import { rampLength } from '../world/clearance';
import { findPath } from '../world/pathfinding';
import { TRACK_CLASSES, type TrackClass } from '../world/track';
import { Commands } from './commands';
import { layGround, planGround } from './groundPlan';
import { DEFAULT_RULES, rules } from './rules';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  rules.narrowUnlocked = 1 as never;
});

const ROW = 30;
function world() {
  const w = simWorld({ terrain: 'grass', size: 64 });
  for (let i = 0; i < w.regions.unlocked.length; i++) w.regions.own(i);
  w.economy.tier = 5;
  w.builder.free = true;
  return w;
}
/** A line of `cls` north to south across the column x. */
function across(w: SimWorld, x: number, cls: TrackClass) {
  for (let y = 10; y <= 50; y++)
    if (!w.builder.placeTrack(x, y, { kind: 'straight', cls }, 0)) throw new Error(`no ${cls}`);
}
const drag = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ x: from + i, y: ROW }));
const RAIL: TrackClass[] = ['narrow', 'branch', 'main', 'trunk'];
/** Must a drag of `cls` pass over `other`, or does it lie across it or under it as it is? */
const passes = (cls: TrackClass, other: TrackClass) =>
  cls === 'hyperloop'
    ? other === 'hyperloop'
    : cls === 'maglev'
      ? other !== 'hyperloop'
      : other === 'maglev';

describe('a drag along the ground', () => {
  it('bridges, or tunnels when asked, exactly where it may not meet a line on the level', () => {
    for (const cross of ['over', 'under'] as const)
      for (const cls of TRACK_CLASSES)
        for (const other of TRACK_CLASSES) {
          // a narrow line and a wide one cross on a piece of their own, as before
          const mixed = RAIL.includes(cls) && RAIL.includes(other);
          const w = world(),
            why = `${cls} ${cross} ${other}`;
          across(w, 30, other);
          const plan = planGround(w.builder, drag(8, 52), cls, cross);
          if (!passes(cls, other)) {
            expect(plan.stretches, why).toEqual([]);
            expect(plan.reason, why).toBeUndefined();
            expect(layGround(w.builder, plan), why).toBe(true);
            // two railways lie across one another on one tile
            if (mixed) expect(w.track.get(30, ROW)?.kind, why).toBe('crossing');
            continue;
          }
          expect(plan.reason, why).toBeUndefined();
          expect(plan.stretches, why).toHaveLength(1);
          const [s] = plan.stretches;
          expect(s.path.length, why).toBe(2 * s.ramp + 1);
          expect(plan.ground.length + s.path.length, why).toBe(45);
          expect(layGround(w.builder, plan), why).toBe(true);
          expect(w.builder.bores[0].way, why).toBe(cross);
          // one line from end to end, and the one crossed untouched
          const end = findPath(
            w.track,
            { x: 8, y: ROW, in: Dir.W },
            (x, y) => x === 51 && y === ROW,
          );
          expect(end, why).not.toBeNull();
          expect(w.track.get(30, ROW)?.cls, why).toBe(other);
        }
  });

  it('has one stretch for crossings close together and one each for those apart', () => {
    for (const cross of ['over', 'under'] as const) {
      const r = rampLength('maglev'),
        close = world();
      across(close, 28, 'branch');
      across(close, 28 + 2 * r, 'branch');
      const one = planGround(close.builder, drag(8, 60), 'maglev', cross);
      expect(one.reason).toBeUndefined();
      expect(one.stretches).toHaveLength(1);
      expect(one.stretches[0].path.length).toBe(4 * r + 1);
      const far = world();
      across(far, 20, 'branch');
      across(far, 20 + 2 * r + 2, 'branch');
      const two = planGround(far.builder, drag(8, 60), 'maglev', cross);
      expect(two.stretches).toHaveLength(2);
      expect(layGround(far.builder, two)).toBe(true);
    }
  });

  it('names the tiles it is short of, and builds nothing', () => {
    const w = world(),
      r = rampLength('maglev');
    across(w, 30, 'branch');
    const before = w.track.pieces.size;
    const plan = planGround(w.builder, drag(30 - r + 2, 52), 'maglev');
    expect(plan).toMatchObject({
      ok: false,
      missing: 2,
      reason: STR.build.rampRoom(2),
      at: { x: 30, y: ROW },
    });
    expect(layGround(w.builder, plan)).toBe(false);
    expect(w.track.pieces.size).toBe(before);
  });

  it('bridges a road for the guideway, and leaves it to a railway', () => {
    const w = world();
    for (let y = 10; y <= 50; y++) w.builder.placeRoad(30, y);
    expect(planGround(w.builder, drag(8, 52), 'branch').stretches).toEqual([]);
    expect(planGround(w.builder, drag(8, 52), 'maglev').stretches).toHaveLength(1);
  });

  it('is one step to undo', () => {
    const w = world();
    across(w, 30, 'branch');
    const commands = new Commands(w);
    const state = () => [...w.track.pieces.keys()].sort((a, b) => a - b);
    const before = state();
    w.builder.free = false;
    // with nothing in store the plan stands with its price, and is not to be built
    const short = planGround(w.builder, drag(8, 52), 'maglev'),
      { cost } = short;
    expect(short.ok).toBe(false);
    expect(short.stretches).toHaveLength(1);
    expect(layGround(w.builder, short)).toBe(false);
    w.builder.free = true;
    w.builder.placeStation(12, ROW - 8, 'depot', 0);
    w.builder.free = false;
    const stock = w.stores.byKey(`st:${w.builder.stations[0].id}`)!;
    for (const id of Object.keys(cost)) stock.amounts.set(id, 100_000);
    const plan = planGround(w.builder, drag(8, 52), 'maglev');
    expect(plan.reason).toBeUndefined();
    expect(commands.act(() => layGround(w.builder, plan))).toBe(true);
    expect(w.builder.bores).toHaveLength(1);
    expect(commands.history.undo()).toEqual({ ok: true });
    expect(state()).toEqual(before);
  });
});
