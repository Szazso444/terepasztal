import { describe, it, expect, beforeEach, vi } from 'vitest';
import { tileLevels } from '../world/elevation';
import { emptyMap } from '../world/mapgen';
import { groundAllowsOn } from '../world/slope';
import { Terrain } from '../world/tiles';
import { RegionState } from '../world/regions';
import {
  TrackGraph,
  TRACK_CLASSES,
  TRACK_ITEMS,
  classesJoin,
  makePiece,
  pieceCost,
  portClass,
  type TrackClass,
  type TrackItem,
} from '../world/track';
import { Dir } from '../engine/iso';
import { Builder, type LinePiece } from '../sim/build';
import { Commands } from '../sim/commands';
import { Rng } from '../engine/rng';
import { simWorld, station } from '../testing/simWorld';
import { planLine } from '../world/trackPlanner';
import { storeWith } from '../testing/storeFixtures';
import { Economy } from '../sim/economy';
import { rules, DEFAULT_RULES } from '../sim/rules';
import { STR } from '../strings';
import {
  bridgeCrossing,
  checkCrossed,
  crossLine,
  crossingFor,
  crossingRefusal,
  crossingRoute,
  layRun,
  planRun,
} from './autoCrossing';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
beforeEach(() => Object.assign(rules, DEFAULT_RULES));

const RES = ['wood', 'stone', 'iron'];
function world(size = 24) {
  const map = emptyMap(4242, size, size, Terrain.Grass),
    track = new TrackGraph(size, size);
  // one depot in the middle reaches every tile
  const regions = new RegionState(map);
  for (let i = 0; i < regions.unlocked.length; i++) regions.own(i);
  const { stores, depot: stock } = storeWith(Object.fromEntries(RES.map((k) => [k, 1000])), {
    x: size >> 1,
    y: size >> 1,
  });
  // the Electric Age: every line is open
  const economy = Object.assign(new Economy(), { tier: 2 });
  const builder = new Builder(map, regions, track, economy, stores);
  return { track, builder, stock };
}
const straight = (cls: TrackClass): TrackItem => ({ kind: 'straight', cls });
/** A north-south run at column x from row y0 to y1, as the track tool's drag gives it. */
const nsRun = (x: number, y0: number, y1: number) =>
  Array.from({ length: y1 - y0 + 1 }, (_, i) => ({ x, y: y0 + i, rot: 0 }));
/** An east-west line of `cls` straights on row y. */
function ewLine(b: Builder, y: number, x0: number, x1: number, cls: TrackClass = 'branch') {
  for (let x = x0; x <= x1; x++) expect(b.placeTrack(x, y, straight(cls), 1)).toBe(true);
}
const crossable = (a: TrackClass, b: TrackClass) =>
  TRACK_ITEMS.some(
    (i) =>
      i.kind === 'crossing' &&
      ((i.cls === a && (i.cls2 ?? i.cls) === b) || (i.cls === b && (i.cls2 ?? i.cls) === a)),
  );
/** The class a piece presents along the axis a straight at `rot` runs. */
const along = (p: ReturnType<typeof makePiece>, rot: number) =>
  portClass(p, rot % 2 === 0 ? Dir.N : Dir.E);

describe('the crossing a run lays by itself', () => {
  it('puts the run class on the run axis and the line class on the other, for every pair', () => {
    for (const run of TRACK_CLASSES)
      for (const line of TRACK_CLASSES)
        for (const rot of [0, 1]) {
          const pick = crossingFor(run, rot, makePiece('straight', 1 - rot, line));
          if (!crossable(run, line)) {
            expect(pick).toEqual({ ok: false, why: 'apart', other: line });
            continue;
          }
          if (!pick?.ok) throw new Error(`${run} x ${line} refused`);
          // a piece the toolbar offers, never one made up for the pair
          expect(TRACK_ITEMS).toContainEqual(pick.item);
          const laid = makePiece('crossing', pick.rot, pick.item.cls, pick.item.cls2);
          expect(along(laid, rot)).toBe(run);
          expect(along(laid, 1 - rot)).toBe(line);
        }
  });

  it('picks the mixed piece in either turn: a Branch Line under a Main Line run and the reverse', () => {
    expect(crossingFor('main', 1, makePiece('straight', 0, 'branch'))).toEqual({
      ok: true,
      item: { kind: 'crossing', cls: 'branch', cls2: 'main' },
      rot: 0,
    });
    expect(crossingFor('branch', 1, makePiece('straight', 0, 'main'))).toEqual({
      ok: true,
      item: { kind: 'crossing', cls: 'branch', cls2: 'main' },
      rot: 1,
    });
    expect(crossingFor('narrow', 0, makePiece('straight', 1, 'branch'))).toEqual({
      ok: true,
      item: { kind: 'crossing', cls: 'narrow', cls2: 'branch' },
      rot: 0,
    });
  });

  it('leaves alone what is not a line across the run', () => {
    expect(crossingFor('branch', 0, undefined)).toBeNull();
    // along the run: a junction, not a crossing
    expect(crossingFor('branch', 0, makePiece('straight', 0, 'branch'))).toBeNull();
    expect(crossingFor('branch', 1, makePiece('straight', 1, 'main'))).toBeNull();
    expect(crossingFor('branch', 0, makePiece('bridge', 0))).toBeNull();
  });

  it('refuses a bridge across the run, and a bridge run across any line', () => {
    expect(crossingFor('branch', 0, makePiece('bridge', 1))).toEqual({
      ok: false,
      why: 'bridge',
      other: 'branch',
    });
    for (const [kind, rot] of [
      ['straight', 1],
      ['bridge', 1],
      ['crossing', 0],
    ] as const)
      expect(bridgeCrossing(0, makePiece(kind, rot)), `${kind} ${rot}`).toMatchObject({
        ok: false,
        why: 'bridge',
      });
    expect(bridgeCrossing(0, makePiece('curve', 0))).toMatchObject({ ok: false, why: 'angle' });
    expect(bridgeCrossing(0, makePiece('bridge', 0))).toBeNull();
    expect(bridgeCrossing(1, undefined)).toBeNull();
    expect(crossingRefusal('branch', { ok: false, why: 'bridge', other: 'branch' })).toBe(
      STR.build.crossBridge,
    );
  });

  it('refuses curves and switches: lines cross only at right angles', () => {
    for (const kind of ['curve', 'switch'] as const)
      for (const rot of [0, 1])
        expect(crossingFor('branch', rot, makePiece(kind, 0, 'narrow'))).toEqual({
          ok: false,
          why: 'angle',
          other: 'narrow',
        });
    expect(crossingRefusal('branch', { ok: false, why: 'angle', other: 'branch' })).toBe(
      STR.build.crossAngle,
    );
  });

  it('passes through a crossing that carries its class along the run, keeping its turn', () => {
    const mixed = makePiece('crossing', 1, 'branch', 'main');
    // at rotation 1 the Branch Line runs east-west and the Main Line north-south
    expect(crossingFor('main', 0, mixed)).toEqual({
      ok: true,
      item: { kind: 'crossing', cls: 'branch', cls2: 'main' },
      rot: 1,
    });
    const plain = makePiece('crossing', 1, 'branch', 'branch');
    expect(crossingFor('branch', 0, plain)).toMatchObject({ ok: true, rot: 1 });
    // a Main Line run across the Branch crossing makes it the mixed one, turned to the run
    expect(crossingFor('main', 0, plain)).toEqual({
      ok: true,
      item: { kind: 'crossing', cls: 'branch', cls2: 'main' },
      rot: 1,
    });
  });
});

describe('a run at a cliff', () => {
  /** Level 0 west of column 12, level 4 from it on, asked through the slope rule. */
  function cliff() {
    const w = world(),
      { map } = w.builder,
      raw = new Uint8Array(map.w * map.h);
    for (let i = 0; i < raw.length; i++) raw[i] = i % map.w >= 12 ? 4 : 0;
    map.generatedLevel = tileLevels({ ...map, generatedLevel: raw });
    w.builder.groundCheck = (x, y, need) => groundAllowsOn(map, x, y, need);
    return w;
  }
  const ewRun = (x0: number, x1: number, y: number) => {
    const step = Math.sign(x1 - x0);
    return Array.from({ length: Math.abs(x1 - x0) + 1 }, (_, i) => ({
      x: x0 + i * step,
      y,
      rot: 1,
    }));
  };

  for (const [from, to, laid] of [
    [8, 16, [8, 9, 10, 11]],
    [16, 8, [12, 13, 14, 15, 16]],
  ] as [number, number, number[]][])
    it(`stops at the first edge it may not cross, from ${from} to ${to}`, () => {
      const { track, builder, stock } = cliff(),
        before = new Map(stock.amounts);
      const plan = planRun(builder, ewRun(from, to, 10), straight('branch'));
      expect(plan.end).toBe(laid.length);
      expect(plan.reason).toBe(STR.build.tooSteep);
      expect(plan.straights).toBe(laid.length);
      const one = pieceCost('straight', 'branch');
      for (const [k, v] of Object.entries(one)) expect(plan.cost[k]).toBe(v * laid.length);
      expect(layRun(builder, plan)).toBe(laid.length);
      const columns = [...track.pieces.keys()].map((k) => k % 24).sort((a, b) => a - b);
      expect(columns).toEqual(laid);
      for (const [k, v] of Object.entries(one))
        expect(stock.amounts.get(k)).toBe((before.get(k) ?? 0) - v * laid.length);
    });

  it('a run along the cliff is laid whole', () => {
    const { builder } = cliff();
    for (const x of [11, 12]) {
      const plan = planRun(builder, nsRun(x, 6, 16), straight('branch'));
      expect(plan.end).toBe(11);
      expect(plan.steps.every((s) => s.ok)).toBe(true);
    }
  });
});

describe('a run laid across lines', () => {
  it('lays the crossing for the pair, keeps the line it crosses whole, and prices it', () => {
    const { track, builder } = world();
    ewLine(builder, 10, 4, 14);
    const line = nsRun(9, 5, 15);
    const plan = planRun(builder, line, straight('main'));
    expect(plan.end).toBe(line.length);
    expect(plan.crossings).toBe(1);
    // the status counts the crossing once, apart from the straights
    expect(plan.straights).toBe(10);
    // ten straights and the crossing in place of the eleventh, less what the straight there gives
    const crossing = pieceCost('crossing', 'branch', 'main'),
      one = pieceCost('straight', 'main'),
      back = pieceCost('straight', 'branch');
    for (const [k, v] of Object.entries(one))
      expect(plan.cost[k]).toBe(
        v * 10 + (crossing[k] ?? 0) - Math.floor((back[k] ?? 0) * rules.refundRate),
      );
    layRun(builder, plan);
    const p = track.get(9, 10)!;
    expect(p.kind).toBe('crossing');
    expect(portClass(p, Dir.N)).toBe('main');
    expect(portClass(p, Dir.E)).toBe('branch');
    // the east-west line still runs through
    expect(track.opensTo(8, 10, Dir.E) && track.opensTo(9, 10, Dir.W)).toBe(true);
    expect(track.opensTo(10, 10, Dir.W) && track.opensTo(9, 10, Dir.E)).toBe(true);
    // a second drag over the same tiles stands already: nothing to lay or pay
    const again = planRun(builder, line, straight('main'));
    expect(again.steps.every((s) => s.stands)).toBe(true);
    expect(again.cost).toEqual({});
  });

  it('stops before a line of another world, and never cuts it', () => {
    const { track, builder } = world();
    ewLine(builder, 10, 4, 14, 'main');
    const line = nsRun(9, 5, 15);
    const plan = planRun(builder, line, straight('narrow'));
    expect(plan.end).toBe(5);
    expect(plan.reason).toBe(STR.build.crossApart(STR.toolbar.trackClass.narrow, 'main line'));
    expect(plan.crossings).toBe(0);
    layRun(builder, plan);
    for (let y = 5; y < 10; y++) expect(track.get(9, y)?.cls).toBe('narrow');
    expect(track.get(9, 10)).toMatchObject({ kind: 'straight', cls: 'main', rot: 1 });
    for (let y = 11; y <= 15; y++) expect(track.get(9, y)).toBeUndefined();
  });

  it('stops laying at the first piece the stock can no longer pay, leaving no loose track', () => {
    const { track, builder, stock } = world();
    const line = nsRun(9, 5, 14);
    const plan = planRun(builder, line, straight('branch'));
    const one = plan.steps[0].cost;
    // enough for four straights, judged one by one every piece looks affordable
    for (const k of Object.keys(stock.amounts)) stock.amounts.set(k, 0);
    for (const [k, v] of Object.entries(one)) stock.amounts.set(k, v * 4);
    const judged = planRun(builder, line, straight('branch'));
    expect(judged.steps.every((s) => s.ok)).toBe(true);
    expect(layRun(builder, judged)).toBe(4);
    for (let y = 5; y < 9; y++) expect(track.get(9, y)?.kind).toBe('straight');
    expect(track.get(9, 9)).toBeUndefined();
  });

  it('stops a bridge run before a bridge across it, and never cuts that bridge', () => {
    const { track, builder } = world();
    const map = builder.map;
    for (let y = 6; y <= 14; y++)
      for (let x = 5; x <= 13; x++) map.terrain[y * map.w + x] = Terrain.Water;
    for (let x = 6; x <= 12; x++)
      expect(builder.placeTrack(x, 10, { kind: 'bridge', cls: 'branch' }, 1)).toBe(true);
    const plan = planRun(builder, nsRun(9, 7, 13), { kind: 'bridge', cls: 'branch' });
    expect(plan.end).toBe(3);
    expect(plan.reason).toBe(STR.build.crossBridge);
    layRun(builder, plan);
    expect(track.get(9, 10)).toMatchObject({ kind: 'bridge', rot: 1 });
    expect(track.get(9, 11)).toBeUndefined();
  });

  it('joins a curve where the run starts or ends, and leaves it as it is', () => {
    const { track, builder } = world();
    expect(builder.placeTrack(9, 10, { kind: 'curve', cls: 'narrow' }, 2)).toBe(true);
    for (const line of [nsRun(9, 10, 14), nsRun(9, 6, 10)]) {
      const plan = planRun(builder, line, straight('narrow'));
      expect(plan.end).toBe(line.length);
      expect(plan.reason).toBeUndefined();
      expect(plan.straights).toBe(4);
      const at = line.findIndex((l) => l.y === 10);
      expect(plan.steps[at]).toMatchObject({ joins: true, stands: true });
      layRun(builder, plan);
      expect(track.get(9, 10)).toMatchObject({ kind: 'curve', rot: 2 });
    }
    for (let y = 6; y <= 14; y++) if (y !== 10) expect(track.get(9, y)?.kind).toBe('straight');
  });

  it('climbs a mountain from its foot: each piece judged with the ones before it down', () => {
    const { track, builder } = world();
    const map = builder.map;
    for (let y = 6; y <= 12; y++) map.terrain[y * map.w + 9] = Terrain.Rock;
    for (let y = 3; y <= 5; y++) expect(builder.placeTrack(9, y, straight('branch'), 0)).toBe(true);
    const line = nsRun(9, 6, 12);
    // alone, a rock tile beyond the foot does not continue a line yet
    expect(builder.checkTrack(9, 8, straight('branch'), 0).reason).toBe(STR.build.mountainLine);
    const plan = planRun(builder, line, straight('branch'));
    expect(plan.steps.every((s) => s.ok)).toBe(true);
    expect(plan.straights).toBe(line.length);
    // judging changed nothing
    expect(track.get(9, 6)).toBeUndefined();
    expect(layRun(builder, plan)).toBe(line.length);
    for (let y = 6; y <= 12; y++) expect(track.get(9, y)?.kind).toBe('straight');
  });

  it('stops at a curve it would meet at an angle', () => {
    const { track, builder } = world();
    expect(builder.placeTrack(9, 10, { kind: 'curve', cls: 'narrow' }, 0)).toBe(true);
    const plan = planRun(builder, nsRun(9, 7, 12), straight('narrow'));
    expect(plan.end).toBe(3);
    expect(plan.reason).toBe(STR.build.crossAngle);
    layRun(builder, plan);
    expect(track.get(9, 10)?.kind).toBe('curve');
    expect(track.get(9, 11)).toBeUndefined();
  });

  it('a crossing its tile refuses stops the run as well', () => {
    const { track, builder } = world();
    ewLine(builder, 10, 4, 14);
    ewLine(builder, 12, 4, 14, 'narrow');
    rules.narrowUnlocked = 0;
    // a wide run reaches the wide line, then the narrow line it may cross only once narrow is open
    const plan = planRun(builder, nsRun(9, 8, 14), straight('branch'));
    expect(plan.end).toBe(4);
    expect(plan.reason).toBe(STR.build.narrowLocked);
    expect(plan.crossings).toBe(1);
    layRun(builder, plan);
    expect(track.get(9, 10)?.kind).toBe('crossing');
    expect(track.get(9, 12)).toMatchObject({ kind: 'straight', cls: 'narrow' });
  });
});

describe('the crossing a dragged line lays (`checkCrossed`)', () => {
  const ROW = 20;
  const COLUMNS = [10, 14, 18, 22, 26];
  // Hyperloop is not in the game yet, so no line of it can stand
  const CLASSES = TRACK_CLASSES.filter((c) => c !== 'hyperloop');

  type LineTrack = Extract<LinePiece, { kind: 'track' }>;
  /** A deep-age world with north-south lines of random kinds across row `ROW`, some wired. */
  function crossed(seed: number) {
    const rng = new Rng(seed);
    const g = simWorld({ terrain: 'grass', size: 40 });
    for (let i = 0; i < g.regions.unlocked.length; i++) g.regions.own(i);
    g.economy.tier = 5;
    const depot = station(g, 'depot', 30, 8);
    const stock = g.stores.byKey(`st:${depot.id}`)!;
    for (const k of RES) stock.amounts.set(k, 5000);
    g.economy.money = 100000;
    const lines = COLUMNS.filter(() => rng.chance(0.6)).map((x) => {
      const cls = rng.pick(CLASSES);
      for (let y = ROW - 2; y <= ROW + 2; y++)
        expect(g.builder.placeTrack(x, y, straight(cls), 0), `${cls} at ${x},${y}`).toBe(true);
      const wired = rng.chance(0.5);
      if (wired) g.catenary.set(x, ROW, 'catenary');
      return { x, cls, wired };
    });
    return { g, stock, lines, cls: rng.pick(CLASSES) };
  }
  const drag = (cls: TrackClass): LineTrack[] => {
    const plan = planLine(
      Array.from({ length: 23 }, (_, i) => ({ x: 7 + i, y: ROW })),
      cls,
    );
    if (!plan.ok) throw new Error(plan.reason);
    return plan.pieces.map((p) => ({
      kind: 'track',
      x: p.x,
      y: p.y,
      item: { kind: p.kind, cls: p.cls },
      rot: p.rot,
    }));
  };
  const tracks = (t: TrackGraph) =>
    [...t.pieces].map(([k, p]) => `${k}:${p.kind}:${p.rot}:${p.cls}:${p.cls2}`).sort();

  it('over random lines: crosses all of other networks or says what is wrong at which tile', () => {
    let laid = 0,
      refusals = 0,
      sameNetwork = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const { g, stock, lines, cls } = crossed(seed);
      const before = tracks(g.track),
        wood = RES.map((k) => stock.amounts.get(k));
      // two railways cross whatever they are; a guideway keeps to the ordinary rules on its own line
      const own = lines.filter((l) => classesJoin(cls, l.cls) && cls === 'maglev'),
        foreign = lines.filter((l) => !own.includes(l)),
        uncrossable = foreign.filter((l) => !crossable(cls, l.cls));
      const { pieces, check, crossing } = checkCrossed(g.builder, drag(cls));
      // the price is that of every piece the line lays, the crossings among them
      const total: Record<string, number> = {};
      for (const step of check.steps)
        if (step.ok && !step.skip)
          for (const [k, v] of Object.entries(step.cost)) total[k] = (total[k] ?? 0) + v;
      expect(check.cost).toEqual(total);
      // judging changes nothing
      expect(tracks(g.track)).toEqual(before);
      expect(crossing.size).toBe(foreign.length - uncrossable.length);
      expect(check.ok, `seed ${seed}: ${check.reason}`).toBe(!own.length && !uncrossable.length);
      for (const l of uncrossable)
        expect(check.steps[l.x - 7].reason).toBe(
          STR.build.atTile(
            crossingRefusal(cls, { ok: false, why: 'apart', other: l.cls }),
            l.x,
            ROW,
          ),
        );
      // a guideway across a guideway is left for the ordinary rules (the drag bridges it)
      for (const l of own) {
        sameNetwork++;
        expect(check.steps[l.x - 7].reason).toBe(STR.build.trackInWay);
      }
      if (!check.ok) {
        refusals++;
        expect(g.builder.placeLine(pieces)).toBe(false);
        expect(tracks(g.track)).toEqual(before);
        expect(RES.map((k) => stock.amounts.get(k))).toEqual(wood);
        continue;
      }
      const commands = new Commands(g);
      const spend = vi.spyOn(stock, 'spend'),
        refund = vi.spyOn(stock, 'refund');
      commands.act(() => g.builder.placeLine(pieces));
      laid++;
      for (let x = 7; x <= 29; x++) {
        const p = g.track.get(x, ROW)!;
        expect(along(p, 1), `seed ${seed} at ${x}`).toBe(cls);
      }
      for (const l of lines) {
        expect(along(g.track.get(l.x, ROW)!, 0)).toBe(l.cls);
        expect(g.catenary.supplyAt(l.x, ROW) ?? null).toBe(l.wired ? 'catenary' : null);
      }
      // the price shown is the price paid: what the straights taken up give is off it already
      expect(spend.mock.calls.map((c) => c[0])).toEqual([check.cost]);
      expect(refund.mock.calls).toEqual([]);
      const after = tracks(g.track);
      expect(commands.history.undo()).toEqual({ ok: true });
      expect(tracks(g.track)).toEqual(before);
      expect(RES.map((k) => stock.amounts.get(k))).toEqual(wood);
      for (const l of lines)
        expect(g.catenary.supplyAt(l.x, ROW) ?? null).toBe(l.wired ? 'catenary' : null);
      expect(commands.history.redo()).toEqual({ ok: true });
      expect(tracks(g.track)).toEqual(after);
    }
    // the layouts reach every case
    expect(laid).toBeGreaterThan(10);
    expect(refusals).toBeGreaterThan(10);
    expect(sameNetwork).toBeGreaterThan(0);
  });

  it('runs on through a standing crossing of the same two lines, at no cost', () => {
    const { builder } = world();
    builder.placeTrack(8, 8, { kind: 'crossing', cls: 'narrow', cls2: 'branch' }, 0);
    // the narrow line runs north to south there: an east-west Branch Line passes through it
    const run: LineTrack[] = [7, 8, 9].map((x) => ({
      kind: 'track',
      x,
      y: 8,
      item: straight('branch'),
      rot: 1,
    }));
    const got = checkCrossed(builder, run);
    expect(got.check.ok).toBe(true);
    expect(got.check.steps[1].skip).toBe(true);
    // any other line would exchange the crossing, which is not the drag's to do
    const other = crossLine(
      builder.track,
      run.map((p) => ({ ...p, item: straight('main') })),
    );
    expect(other.crossing.size).toBe(0);
  });

  it('refuses a curve and a switch of another network at their tile', () => {
    const { builder } = world();
    for (const kind of ['curve', 'switch'] as const) {
      const y = kind === 'curve' ? 4 : 12;
      expect(builder.placeTrack(8, y, { kind, cls: 'branch' }, 0)).toBe(true);
      const got = checkCrossed(builder, [
        { kind: 'track', x: 7, y, item: straight('narrow'), rot: 1 },
        { kind: 'track', x: 8, y, item: straight('narrow'), rot: 1 },
      ]);
      expect(got.check.reason).toBe(STR.build.atTile(STR.build.crossAngle, 8, y));
    }
  });

  it('says the age the crossing waits for, at its tile', () => {
    const { builder } = world();
    expect(builder.placeTrack(8, 8, straight('narrow'), 0)).toBe(true);
    builder.economy.tier = 0;
    const item = { kind: 'crossing', cls: 'narrow', cls2: 'branch' } as const;
    const why = builder.checkTrack(7, 8, item, 1).reason;
    const got = checkCrossed(builder, [
      { kind: 'track', x: 7, y: 8, item: straight('branch'), rot: 1 },
      { kind: 'track', x: 8, y: 8, item: straight('branch'), rot: 1 },
    ]);
    if (why) expect(got.check.reason).toBe(STR.build.atTile(why, 8, 8));
    else expect(got.check.ok).toBe(true);
  });

  it('two clicks in one row cross the line between them, and only then', () => {
    const { builder } = world();
    for (let y = 2; y <= 14; y++) builder.placeTrack(8, y, straight('narrow'), 0);
    const route = crossingRoute(builder, { x: 4, y: 8 }, { x: 12, y: 8 }, 'branch')!;
    expect(route.check.ok).toBe(true);
    expect(route.pieces).toHaveLength(9);
    expect(route.pieces.filter((p) => p.kind === 'track' && p.item.kind === 'crossing')).toEqual([
      expect.objectContaining({ x: 8, y: 8 }),
    ]);
    // the other way round too; nothing to cross or a diagonal pair is the search's
    expect(crossingRoute(builder, { x: 12, y: 8 }, { x: 4, y: 8 }, 'branch')!.check.ok).toBe(true);
    expect(crossingRoute(builder, { x: 4, y: 18 }, { x: 12, y: 18 }, 'branch')).toBeNull();
    // two railways of one network cross on the level as well
    expect(crossingRoute(builder, { x: 4, y: 8 }, { x: 12, y: 8 }, 'narrow')!.check.ok).toBe(true);
    expect(crossingRoute(builder, { x: 4, y: 8 }, { x: 12, y: 9 }, 'branch')).toBeNull();
  });
});
