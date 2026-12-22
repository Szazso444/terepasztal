// Money moves only through recorded transactions (#910): every change of `economy.money` over a
// tick or a command equals what went through `spend` (when it said yes), `charge` and `earn`,
// plus the direct writes the code is known to make, which are named below and checked one by one.
// `earned` rises by exactly the positive `earn` amounts and by nothing else. The cargo half is
// the conservation of what a train picks up and sets down, against the store or station it
// touched. Seeded worlds from the shared headless fixture, nothing from the wall clock.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Rng } from '../engine/rng';
import { simWorld, line, station, type SimWorld } from '../testing/simWorld';
import { rules, DEFAULT_RULES } from './rules';
import { setSupplyMode, DEFAULT_SUPPLY } from './supply';
import { setSeasonOffset } from './weather';
import { resetStationIds, type Station } from './stations';
import { resetTrainIds, defaultStop, type StopPlan } from './trains';
import { Commands } from './commands';
import { SimStep } from './step';
import { Economy } from './economy';
import { SIM_STEP } from './time';
import type { TrackItem } from '../world/track';
import { tileLevels } from '../world/elevation';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setSupplyMode(DEFAULT_SUPPLY);
  setSeasonOffset(0);
  resetTrainIds();
  resetStationIds();
});

/**
 * The only places that may write `economy.money` without a transaction, by the function that
 * does it. Both give back what a construction cost: "it was never earned" (build.ts `fillDug`,
 * buildLog.ts `settle`). Anything else that writes it fails the test naming its stack.
 */
const DIRECT_WRITERS = ['fillDug', 'settle'];

interface DirectWrite {
  delta: number;
  field: 'money' | 'earned';
  by: string | null;
  stack: string;
}

/** What went through the methods, and what was written around them. */
class Ledger {
  expectedMoney: number;
  expectedEarned: number;
  readonly direct: DirectWrite[] = [];
  readonly calls = { spend: 0, refused: 0, charge: 0, earn: 0 };
  private money: number;
  private earned: number;
  private inside = 0;

  constructor(readonly economy: Economy) {
    this.money = this.expectedMoney = economy.money;
    this.earned = this.expectedEarned = economy.earned;
    const field = (name: 'money' | 'earned') =>
      Object.defineProperty(economy, name, {
        configurable: true,
        get: () => this[name],
        set: (v: number) => {
          if (this.inside === 0) this.directWrite(name, v - this[name]);
          this[name] = v;
        },
      });
    field('money');
    field('earned');
    const wrap = <K extends 'spend' | 'charge' | 'earn'>(
      name: K,
      after: (v: number, result: unknown) => void,
    ) => {
      const original = economy[name].bind(economy) as (v: number) => unknown;
      (economy as unknown as Record<string, unknown>)[name] = (v: number) => {
        this.inside++;
        try {
          const result = original(v);
          after(v, result);
          return result;
        } finally {
          this.inside--;
        }
      };
    };
    wrap('spend', (v, ok) => {
      this.calls.spend++;
      if (ok) this.expectedMoney -= v;
      else this.calls.refused++;
    });
    wrap('charge', (v) => {
      this.calls.charge++;
      this.expectedMoney -= v;
    });
    wrap('earn', (v) => {
      this.calls.earn++;
      this.expectedMoney += v;
      if (v > 0) this.expectedEarned += v;
    });
  }

  private directWrite(field: 'money' | 'earned', delta: number) {
    const stack = new Error().stack ?? '';
    const by = DIRECT_WRITERS.find((f) => new RegExp(`\\b${f}\\b`).test(stack)) ?? null;
    this.direct.push({ delta, field, by, stack });
    if (field === 'money') this.expectedMoney += delta;
  }

  /** The property, at one moment: `where` names the tick or command for the failure message. */
  check(where: string) {
    const stray = this.direct.filter((d) => d.by === null || d.field !== 'money' || d.delta < 0);
    expect(
      stray.map((d) => `${d.field} ${d.delta} by:\n${d.stack.split('\n').slice(2, 7).join('\n')}`),
      `${where}: a write outside a transaction`,
    ).toEqual([]);
    expect(this.money, `${where}: money`).toBeCloseTo(this.expectedMoney, 6);
    expect(this.earned, `${where}: earned`).toBeCloseTo(this.expectedEarned, 6);
  }
}

// ------------------------------------------------------------------------------------------------
// Trains, deliveries, contracts, fuel bought on the market

const LINE_X0 = 6;
const LINE_X1 = 50;
const ROW = 12;
/** The most a quarry and a farm make between two ticks, in units. */
const MADE = 0.01;
const stop = (s: Station): StopPlan => ({ ...defaultStop(s.id), waitFull: false });

/** A line with a depot, a quarry, a farm and a town (which takes their goods, and is a contract end), on the market. */
function freightWorld(seed: number) {
  const w = simWorld({ terrain: 'grass', size: 64, seed, market: true });
  for (let i = 0; i < w.regions.unlocked.length; i++) w.regions.own(i);
  w.economy.money = 60000;
  line(w, LINE_X0, ROW, LINE_X1);
  const depot = station(w, 'depot', LINE_X0 - 2, ROW);
  const quarry = station(w, 'quarry', LINE_X0 + 10, ROW - 1);
  const warehouse = station(w, 'town', LINE_X1 - 12, ROW - 1);
  const farm = station(w, 'farm', LINE_X0 + 26, ROW - 1);
  quarry.storage.set('stone', 3000);
  farm.storage.set('wheat', 3000);
  // the depot's store holds fuel for the first trains only: the rest is bought, with money
  const store = w.stores.byKey(`st:${depot.id}`)!;
  for (const r of ['coal', 'water', 'oil']) store.add(r, 200);
  const spawn = (n: number) => {
    const loco = w.inventory.add('f7', 0);
    const hopper = w.inventory.add('wood_hopper', 0);
    const t = w.fleet.create(
      [loco.uid],
      [hopper.uid],
      n % 2 ? [stop(quarry), stop(warehouse)] : [stop(farm), stop(warehouse), stop(quarry)],
      undefined,
      'schedule',
      depot.id,
    );
    // a depot with a train still in its way sends none out: that one is simply not added
    if (typeof t !== 'string') {
      t.coal = t.coalCap;
      t.water = 1000;
    }
  };
  return { w, depot, quarry, warehouse, farm, spawn };
}

describe('money through a running world', () => {
  for (const seed of [11, 12, 13]) {
    it(`balances after every tick of trains, contracts and the market (seed ${seed})`, () => {
      const { w, spawn, depot } = freightWorld(seed);
      const commands = new Commands(w);
      const depotStore = w.stores.byKey(`st:${depot.id}`)!;
      let completed = 0;
      // cargo: what the stations hold plus what the wagons carry, plus what a contract took in
      // from a delivery, changes only where goods are made. Only the quarry and the farm make
      // stone and wheat, a few thousandths a tick; nothing else creates or destroys them, so a
      // load lost or made out of nothing (a wagonload is 20 units) shows as more than `MADE`
      const GOODS_TRACKED = ['stone', 'wheat'];
      const held = (c: string) =>
        w.builder.stations.reduce((a, s) => a + s.stored(c), 0) +
        w.fleet.trains.reduce(
          (a, t) => a + t.wagons.reduce((b, g) => b + (g.cargo === c ? g.amount : 0), 0),
          0,
        );
      // a delivery a contract takes in is credited to it and is not stored: the one sink
      const delivered = w.fleet.onDelivery!;
      let credited = new Map<string, number>();
      w.fleet.onDelivery = (e) => {
        const n = delivered(e);
        credited.set(e.cargo, (credited.get(e.cargo) ?? 0) + n);
        return n;
      };
      const total = new Map(GOODS_TRACKED.map((c) => [c, held(c)]));
      const wagonLoad = (c: string) =>
        w.fleet.trains.reduce(
          (a, t) => a + t.wagons.reduce((b, g) => b + (g.cargo === c ? g.amount : 0), 0),
          0,
        );
      let moved = 0;
      let lastLoad = 0;
      const led = new Ledger(w.economy);
      const step = new SimStep(w);
      const ctx = { mode: 'play' as const, weather: false, stockCap: () => 1e9 };
      const rng = new Rng(seed);
      let offered = 0;
      for (let tick = 0; tick < 6000; tick++) {
        if (tick % 150 === 0 && tick < 600) spawn(tick / 150);
        // contracts: offer, accept, and cancel some, so that fines and payouts both happen
        if (tick % 300 === 0) {
          const c = w.contracts.generate(w.clock.time, true);
          if (c) {
            offered++;
            w.contracts.accept(c, w.clock.time);
          }
        }
        if (tick % 900 === 450) {
          const c = w.contracts.active.find((k) => w.contracts.canCancel(k));
          if (c) {
            const dest = w.builder.stationById(c.destId);
            // half are filled by a delivery (the payout), half cancelled (the fine)
            if (dest && rng.next() < 0.5)
              w.contracts.onDelivery({
                cargo: c.cargo,
                amount: c.amount,
                origin: c.originId,
                station: dest,
                train: w.fleet.trains[0],
              });
            else w.contracts.cancel(c);
            completed += c.status === 'done' ? 1 : 0;
          }
        }
        // the player's market desk: a spot buy and a spot sale at the depot's store
        if (tick % 200 === 100) {
          commands.spotBuy('coal', 20 + rng.int(0, 30), depotStore);
          commands.spotSell('coal', 15 + rng.int(0, 30), depotStore);
        }
        w.clock.time += SIM_STEP;
        step.run(SIM_STEP, ctx);
        led.check(`seed ${seed} tick ${tick}`);
        for (const c of GOODS_TRACKED) {
          const now = held(c),
            made = now - total.get(c)! + (credited.get(c) ?? 0);
          expect(
            made,
            `seed ${seed} tick ${tick}: ${c} lost between stations and wagons`,
          ).toBeGreaterThan(-1e-6);
          expect(
            made,
            `seed ${seed} tick ${tick}: ${c} made between stations and wagons`,
          ).toBeLessThan(MADE);
          total.set(c, now);
        }
        credited = new Map();
        const load = wagonLoad('stone') + wagonLoad('wheat');
        if (load !== lastLoad) moved++;
        lastLoad = load;
      }
      expect(moved, `seed ${seed}: wagons loaded and unloaded`).toBeGreaterThan(4);
      // the run really exercised the paths: deliveries earned, something was bought or fined
      expect(led.calls.earn, `seed ${seed}: earns`).toBeGreaterThan(0);
      expect(led.calls.charge + led.calls.spend, `seed ${seed}: costs`).toBeGreaterThan(0);
      expect(offered).toBeGreaterThan(0);
      expect(completed, `seed ${seed}: a contract paid out`).toBeGreaterThan(0);
      expect(w.economy.earned, `seed ${seed}`).toBeGreaterThan(0);
    });
  }
});

// ------------------------------------------------------------------------------------------------
// Building, demolishing, digging, filling, undo and redo

const STRAIGHT: TrackItem = { kind: 'straight', cls: 'branch' };
const GOODS = { wood: 5000, stone: 5000, iron: 5000, coal: 5000, steel: 5000, planks: 5000 };

function buildWorld(seed: number) {
  const w = simWorld({ terrain: 'grass', size: 64, seed });
  // a plateau of level 5 under most of the build area, so that there is rock to dig into
  const raw = Uint8Array.from({ length: 64 * 64 }, (_, i) => {
    const x = i % 64,
      y = Math.floor(i / 64);
    return x >= 10 && x < 40 && y >= 16 && y < 48 ? 5 : 0;
  });
  w.map.generatedLevel = tileLevels({ ...w.map, generatedLevel: raw });
  for (let i = 0; i < w.regions.unlocked.length; i++) w.regions.own(i);
  w.economy.tier = 5;
  const depot = station(w, 'depot', 30, 10);
  const stock = w.stores.byKey(`st:${depot.id}`)!;
  for (const [id, n] of Object.entries(GOODS)) stock.amounts.set(id, n);
  w.economy.money = 500000;
  return { w, commands: new Commands(w) };
}

/** One random player action; returns its name for the failure message. */
function act(w: SimWorld, commands: Commands, rng: Rng, roads: { x: number; y: number }[]): string {
  const x = 4 + rng.int(0, 39);
  const y = 18 + rng.int(0, 29);
  const rot = rng.int(0, 1);
  const roll = rng.int(0, 11);
  const b = w.builder;
  const done = (name: string, f: () => unknown) => {
    commands.act(f);
    return `${name} ${x},${y}`;
  };
  switch (roll) {
    case 0:
    case 1:
      return done('placeTrack', () => b.placeTrack(x, y, STRAIGHT, rot));
    case 2:
      return done('removeTrack', () => {
        const all = [...w.track.anchors()];
        if (all.length) {
          const t = all[rng.int(0, all.length - 1)];
          b.removeTrack(t.x, t.y);
        }
      });
    case 3:
      return done('placeStation', () => b.placeStation(x, y, rng.next() < 0.5 ? 'farm' : 'quarry'));
    case 4:
      return done('removeStation', () => {
        const s = b.stations.find((s) => s.def.id !== 'depot');
        if (s) b.removeStation(s);
      });
    case 5:
      return done('spawnDecor', () => b.spawnDecor(x, y, 'water_tower', 0));
    case 6:
      return done('removeDecor', () => {
        const all = [...b.decor.values()];
        if (all.length) {
          const d = all[rng.int(0, all.length - 1)];
          b.removeDecor(d.x, d.y);
        }
      });
    case 7:
      return done('placeRoad', () => {
        if (b.placeRoad(x, y)) roads.push({ x, y });
      });
    case 8:
      return done('removeRoad', () => {
        const r = roads.splice(rng.int(0, Math.max(0, roads.length - 1)), 1)[0];
        if (r) b.removeRoad(r.x, r.y);
      });
    case 9:
      return done('reshape', () => b.reshapeGround([{ x, y }], rng.next() < 0.5 ? 1 : -1));
    case 10:
      return done('dig', () => b.dig([{ x, y }], 0));
    default:
      // dug and filled again: the back-fill pays its refund straight into the money
      return done('dig then fillDug', () => {
        if (b.dig([{ x, y }], 0)) b.fillDug(x, y);
      });
  }
}

describe('money through building, demolishing and undo', () => {
  const seeds = [1, 2, 3, 4, 5, 6];
  const seen = new Map<string, number>();
  for (const seed of seeds) {
    it(`balances after every build, demolition, undo and redo (seed ${seed})`, () => {
      const { w, commands } = buildWorld(seed);
      const led = new Ledger(w.economy);
      const rng = new Rng(seed);
      const log: string[] = [];
      const roads: { x: number; y: number }[] = [];
      for (let i = 0; i < 160; i++) {
        const r = rng.int(0, 9);
        let what: string;
        if (r < 6) what = act(w, commands, rng, roads);
        else if (r < 8) what = `undo ${JSON.stringify(commands.history.undo().ok)}`;
        else what = `redo ${JSON.stringify(commands.history.redo().ok)}`;
        log.push(what);
        led.check(`seed ${seed} step ${i} (${what}); last 5: ${log.slice(-5).join(' | ')}`);
      }
      for (const d of led.direct) seen.set(d.by!, (seen.get(d.by!) ?? 0) + 1);
      expect(led.calls.spend, `seed ${seed}: paid builds`).toBeGreaterThan(0);
    });
  }

  it('the named direct writes happen, give money back and never count as earned', () => {
    // runs after the seeds above: both named writers were exercised by them
    expect([...seen.keys()].sort()).toEqual([...DIRECT_WRITERS].sort());
  });
});
