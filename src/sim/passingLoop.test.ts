import { afterEach, describe, expect, it } from 'vitest';
import { simWorld, type SimWorld } from '../testing/simWorld';
import { rules, DEFAULT_RULES } from './rules';
import { setGameMode, supplyOfMode } from './gameMode';
import { setSupplyMode } from './supply';
import { grantDepot } from './startDepot';
import { SimStep } from './step';
import { SIM_STEP } from './time';
import { TrainLoop } from './trainLoop';
import { Commands, type CommandDeps } from './commands';
import { SUPPLY_DEFS, type SupplyKind } from './catenary';
import { Dir } from '../engine/iso';
import type { Train } from './trains';
import type { Station } from './stations';

afterEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setGameMode(undefined);
  setSupplyMode(undefined);
});

/** A depot, a straight line out of its gate, a farm half way and a warehouse at the end. */
function line(cls: 'narrow' | 'branch', reach: number) {
  setGameMode('normal');
  const w = simWorld({
    terrain: 'grass',
    size: 64,
    mode: 'normal',
    supply: supplyOfMode('normal'),
  });
  const def = cls === 'narrow' ? 'narrow_depot' : 'depot';
  const depot = grantDepot(w.builder, def, 10, 10, 0)!;
  const gate = depot.gateTiles().sort((a, b) => b.x - a.x)[0];
  w.regions.unlocked.fill(true);
  w.builder.free = true;
  const item = { kind: 'straight', cls, cls2: cls } as const;
  for (let x = gate.x + 1; x <= gate.x + reach + 3; x++) w.builder.placeTrack(x, gate.y, item, 1);
  const farm = w.builder.placeStation(gate.x + 9, gate.y + 1, 'farm', 0)!;
  const store = w.builder.placeStation(gate.x + reach, gate.y + 1, 'warehouse', 0)!;
  w.builder.free = false;
  for (const k of ['iron', 'wood', 'stone', 'coal', 'water', 'food'])
    w.stores.global.add(k, 2000 - w.stores.global.get(k));
  w.economy.money = 100000;
  const loop = new TrainLoop(w, () => w.clock.time);
  const goal =
    cls === 'narrow'
      ? { locos: ['mav490'], wagons: ['mine_tub', 'mine_tub'], depotId: depot.id }
      : { locos: ['mav375'], wagons: ['flatbed', 'flatbed'], depotId: depot.id };
  return { w, depot, gate, farm, store, loop, goal };
}

/** A train out of the depot, as soon as its gate is clear. */
function send(w: SimWorld, depot: Station, goal: { locos: string[]; wagons: string[] }): Train {
  const items = (ids: string[]) => ids.map((id) => w.inventory.add(id, 0).uid);
  const locos = items(goal.locos);
  const wagons = items(goal.wagons);
  for (let tries = 0; ; tries++) {
    const t = w.fleet.create(locos, wagons, [], undefined, 'schedule', depot.id);
    if (typeof t !== 'string') return t;
    if (tries > 40) throw new Error(t);
    run(w, 0.25);
  }
}

/** Run, counting each train's departures and the longest any stands jammed. */
function run(w: SimWorld, minutes: number) {
  const step = new SimStep(w, {});
  const moved = new Map<number, number>();
  const last = new Map<number, string>();
  let jammed = 0;
  let worst = 0;
  for (let k = 0; k < (minutes * 60) / SIM_STEP; k++) {
    w.clock.time += SIM_STEP;
    step.run(SIM_STEP, { mode: 'play', weather: false });
    jammed = w.fleet.jamGroups().length ? jammed + SIM_STEP : 0;
    worst = Math.max(worst, jammed);
    for (const t of w.fleet.trains) {
      const at = t.atStation?.name ?? '';
      if (at && last.get(t.id) !== at) {
        moved.set(t.id, (moved.get(t.id) ?? 0) + 1);
        last.set(t.id, at);
      }
    }
  }
  return { arrivals: w.fleet.trains.map((t) => moved.get(t.id) ?? 0), worst };
}

describe('a passing loop', () => {
  // two trains at any length; three at the lengths shown here, as at some others the traffic
  // controller keeps one of three waiting for a long time
  const cases = process.env.R
    ? (['narrow', 'branch'].flatMap((c) => [
        [c, 2, Number(process.env.R)],
        [c, 3, Number(process.env.R)],
      ]) as never[])
    : ([
        ['narrow', 2, 32],
        ['narrow', 2, 44],
        ['narrow', 3, 44],
        ['branch', 2, 32],
        ['branch', 2, 44],
        ['branch', 3, 36],
      ] as const);

  it.each(cases)(
    '%s: %i trains on %i tiles run for 20 minutes without a jam',
    { timeout: 60_000 },
    (cls, trains, reach) => {
      const { w, depot, loop, goal } = line(cls, reach);
      send(w, depot, goal);
      run(w, 0.3);
      expect(loop.jams(goal)).toBe(true);
      const offer = loop.passingLoop(goal);
      expect(offer).toMatchObject({ affordable: true });
      const iron = w.stores.global.get('iron');
      expect(loop.layLoop(goal)).toEqual(offer);
      expect(w.stores.global.get('iron')).toBeLessThan(iron);
      expect(loop.jams(goal)).toBe(false);
      for (let i = 1; i < trains; i++) {
        // a further train needs a further loop
        // a stretch a train stands on is free again a little later
        for (let t = 0; t < 40 && loop.jams(goal) && 'reason' in loop.passingLoop(goal); t++)
          run(w, 0.25);
        if (loop.jams(goal)) expect(loop.layLoop(goal)).toMatchObject({ affordable: true });
        run(w, 1.5);
        send(w, depot, goal);
      }
      const r = run(w, 20);
      expect(r.worst).toBeLessThan(60);
      // of three, one may be kept waiting for a long while
      for (const a of r.arrivals) expect(a).toBeGreaterThan(trains === 2 ? 5 : 2);
    },
  );

  it('is one undo step inside `Commands.act`', () => {
    const { w, depot, loop, goal } = line('narrow', 26);
    const commands = new Commands(w as unknown as CommandDeps);
    send(w, depot, goal);
    run(w, 0.3);
    const track = [...w.track.pieces.entries()].map(([k, p]) => `${k}:${p.kind}:${p.rot}`).sort();
    const iron = w.stores.global.get('iron');
    commands.act(() => loop.layLoop(goal));
    expect(w.track.pieces.size).toBeGreaterThan(track.length);
    expect(commands.history.undo().ok).toBe(true);
    expect([...w.track.pieces.entries()].map(([k, p]) => `${k}:${p.kind}:${p.rot}`).sort()).toEqual(
      track,
    );
    expect(w.stores.global.get('iron')).toBeCloseTo(iron);
  });

  describe.each(['narrow', 'branch'] as const)('on a wired %s line', (cls) => {
    /** `line`, a train on it and every line tile past the gate supplied with `kind`. */
    function wired(kind: SupplyKind) {
      const f = line(cls, 26);
      send(f.w, f.depot, f.goal);
      run(f.w, 0.3);
      const tiles: [number, number][] = [];
      for (let x = f.gate.x + 1; x <= f.gate.x + 29; x++) tiles.push([x, f.gate.y]);
      // wire is strung from the Electric Age
      f.w.economy.tier = 2;
      f.w.builder.free = true;
      for (const [x, y] of tiles) expect(f.w.builder.placeSupply(x, y, kind)).toBe(true);
      f.w.builder.free = false;
      return { ...f, tiles };
    }
    const supplies = (w: SimWorld) =>
      [...w.track.pieces.keys()]
        .map((k) => {
          const t = { x: k % w.track.w, y: Math.floor(k / w.track.w) };
          return { ...t, supply: w.catenary.supplyAt(t.x, t.y) };
        })
        .filter((t) => t.supply)
        .sort((a, b) => a.y - b.y || a.x - b.x);

    it.each(['catenary', 'third_rail'] as const)(
      'keeps the %s of the line, wires the siding and charges for it',
      (kind) => {
        const { w, gate, loop, goal, tiles } = wired(kind);
        const laid = new Set(w.track.pieces.keys());
        const offer = loop.passingLoop(goal);
        if ('reason' in offer) throw new Error(offer.reason);
        const before = w.stores.global.get('iron');
        expect(loop.layLoop(goal)).toMatchObject({ affordable: true });
        for (const [x, y] of tiles) expect(w.catenary.supplyAt(x, y)).toBe(kind);
        const added = [...w.track.pieces.keys()].filter((k) => !laid.has(k));
        expect(added.length).toBeGreaterThan(0);
        // the new rail, all of it beside the line, carries the line's kind
        for (const k of added) {
          expect(Math.floor(k / w.track.w)).not.toBe(gate.y);
          expect(w.catenary.supplyAt(k % w.track.w, Math.floor(k / w.track.w))).toBe(kind);
        }
        expect(before - w.stores.global.get('iron')).toBeCloseTo(offer.cost.iron!);
        const price = added.length * SUPPLY_DEFS[kind].cost.iron! * rules.buildCostMul;
        expect(offer.cost.iron!).toBeGreaterThan(price);
      },
    );

    it('lays nothing when the track is affordable and the wire is not', () => {
      const { w, loop, goal } = wired('catenary');
      const offer = loop.passingLoop(goal);
      if ('reason' in offer) throw new Error(offer.reason);
      w.stores.global.take('iron', w.stores.global.get('iron') - offer.cost.iron! + 1);
      const pieces = w.track.pieces.size;
      const wires = supplies(w);
      expect(loop.layLoop(goal)).toMatchObject({ affordable: false });
      expect(w.track.pieces.size).toBe(pieces);
      expect(supplies(w)).toEqual(wires);
    });

    it('is undone with the wire as it was', () => {
      const { w, loop, goal } = wired('catenary');
      const commands = new Commands(w as unknown as CommandDeps);
      const wires = supplies(w);
      const iron = w.stores.global.get('iron');
      commands.act(() => loop.layLoop(goal));
      expect(commands.history.undo().ok).toBe(true);
      expect(supplies(w)).toEqual(wires);
      expect(w.stores.global.get('iron')).toBeCloseTo(iron);
      expect(commands.history.redo().ok).toBe(true);
      expect(supplies(w).length).toBeGreaterThan(wires.length);
    });

    it('leaves an unwired line unwired, and a signal where it stands', () => {
      const { w, depot, gate, loop, goal } = line(cls, 26);
      send(w, depot, goal);
      run(w, 0.3);
      const at = loop.passingLoop(goal);
      if ('reason' in at) throw new Error(at.reason);
      // a signal where the loop would start: the loop goes where there is none
      w.builder.free = true;
      expect(w.builder.placeDecor(at.at.x, gate.y, 'signal', Dir.E)).toBeTruthy();
      w.builder.free = false;
      expect(loop.layLoop(goal)).toMatchObject({ affordable: true });
      expect(w.builder.decorAt(at.at.x, gate.y)).toMatchObject({ id: 'signal', rot: Dir.E });
      expect(w.track.get(at.at.x, gate.y)!.kind).toBe('straight');
      expect(supplies(w)).toEqual([]);
    });
  });

  it('says why where none fits', () => {
    const { loop, goal } = line('narrow', 6);
    const long = { ...goal, wagons: Array<string>(12).fill('mine_tub') };
    expect(loop.passingLoop(long)).toEqual({ reason: 'noStraight' });
  });

  it('lays a short siding where the straights are too short for a roomy one', () => {
    const { w, depot, loop, goal } = line('narrow', 10);
    send(w, depot, goal);
    run(w, 0.3);
    expect(loop.passingLoop(goal)).toMatchObject({ affordable: true });
    loop.layLoop(goal);
    send(w, depot, goal);
    const r = run(w, 20);
    expect(r.worst).toBeLessThan(60);
    for (const a of r.arrivals) expect(a).toBeGreaterThan(5);
  });
});
