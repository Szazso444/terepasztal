// Goods are conserved where research takes its share: what leaves a train at a station within reach
// of a Laboratory is exactly what a landmark, research, a contract, the store and (with Overflow
// Sales) the market take, each in that order and none twice.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { content } from '../data/content';
import { wagonDef } from '../gacha/items';
import { forAll } from '../testing/property';
import { line, simWorld, station } from '../testing/simWorld';
import type { Contract } from './contracts';
import { Research } from './research';
import type { Store } from './stores';
import { RESEARCH_FIELDS, setResearchEffects } from './researchEffects';
import { DEFAULT_RULES, rules } from './rules';
import { setSupplyMode } from './supply';
import { Train, defaultStop, type TickCtx } from './trains';
import type { Rng } from '../engine/rng';

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setSupplyMode('simple');
  setResearchEffects();
});
afterEach(() => {
  setResearchEffects();
  Object.assign(rules, DEFAULT_RULES);
});

const CARDS = ['ballast', 'wood_firing', 'market_day'] as const;

interface Case {
  wagons: number[];
  /** per field: null = no card at work, else what it misses, what it has, and whether it is on */
  fields: ({ missing: number; got: number; on: boolean } | null)[];
  landmark: number;
  contract: number;
  room: number;
  overflow: boolean;
  cranes: boolean;
  gdt: number;
}

const gen = (rng: Rng): Case => {
  const some = (max: number) => (rng.int(0, 2) === 0 ? 0 : rng.int(1, max));
  return {
    wagons: Array.from({ length: rng.int(1, 3) }, () =>
      rng.int(0, 3) === 0 ? rng.int(1000, 100000) : rng.int(1, 60),
    ),
    fields: RESEARCH_FIELDS.map(() =>
      rng.int(0, 3) === 0
        ? null
        : { missing: rng.int(1, 40), got: rng.int(0, 20) / 2, on: rng.int(0, 4) !== 0 },
    ),
    landmark: some(30),
    contract: some(30),
    room: some(30),
    overflow: rng.int(0, 1) === 1,
    cranes: rng.int(0, 1) === 1,
    // from a step that moves a fraction of a unit to one that empties any train
    gdt: [0.05, 0.1, 1, 1e7][rng.int(0, 3)],
  };
};

function run(c: Case) {
  setResearchEffects();
  const w = simWorld({ terrain: 'grass', size: 64 });
  line(w, 2, 30, 62);
  const here = station(w, 'warehouse', 4, 29);
  const there = station(w, 'warehouse', 20, 29);
  w.builder.free = true;
  const lab = w.builder.placeBuilding(4, 26, 'laboratory');
  w.builder.free = false;
  expect(lab, 'laboratory placed').toBeTruthy();
  const r = new Research({
    seed: () => 1,
    tier: () => 0,
    residents: () => 120,
    buildings: () => w.builder.buildings.values(),
  });
  const done = [...(c.overflow ? ['overflow_sales'] : []), ...(c.cranes ? ['loading_cranes'] : [])];
  r.load({ done });
  RESEARCH_FIELDS.forEach((x, i) => {
    const f = c.fields[i];
    if (!f) return;
    Object.assign(r.fields[x], {
      card: CARDS[i],
      offer: [],
      cargo: 'coal',
      need: f.got + f.missing,
      got: f.got,
      on: f.on,
    });
  });
  expect(r.reaches(here)).toBe(true);

  const dock = here.dock as Store;
  dock.amounts.set('coal', Math.max(0, dock.cap('coal') - c.room));
  const stored = dock.get('coal');

  let landmark = c.landmark;
  let research = 0;
  const contract = {
    id: 1,
    templateId: 't',
    name: 'x',
    rarity: 'common',
    cargo: 'coal',
    amount: c.contract,
    delivered: 0,
    originId: 999,
    destId: here.id,
    payout: 0,
    duration: 1000,
    expires: 1000,
    acceptedAt: 0,
    status: 'active',
    trainId: null,
  } as unknown as Contract;
  if (c.contract) w.contracts.contracts.push(contract);

  // the chain `Game.init` wires (src/game.ts): landmarks first, then research
  w.fleet.landmarkWants = (s, cargo) => landmark + r.wants(s, cargo);
  w.fleet.landmarkCredit = (e) => {
    const n = Math.min(e.amount, landmark);
    landmark -= n;
    const taken = e.amount - n > 1e-6 ? r.credit({ ...e, amount: e.amount - n }) : 0;
    research += taken;
    return n + taken;
  };
  let sold = 0;
  w.economy.onGain = (g) => {
    if (g.source === 'trade') sold += g.amount;
  };
  w.fleet.market = { sellPrice: () => 1 };

  const t = new Train([
    { uid: 1, level: 1, def: content.locomotives.find((d) => d.id === 'big_boy')! },
  ]);
  t.wagons = c.wagons.map((amount, i) => ({
    uid: 100 + i,
    def: wagonDef('steel_hopper'),
    level: 0,
    cargo: 'coal',
    amount,
    origin: 999,
  }));
  t.schedule = [{ ...defaultStop(here.id), load: 'none' }, defaultStop(there.id)];
  // full tanks: the stop refuels nothing out of the dock that is being measured
  t.coal = t.coalCap;
  t.water = t.waterCap;
  t.atStation = here;
  t.state = 'loading';
  t.stateTime = 1;
  const ctx = (w.fleet as unknown as { ctx(n: number, s: number): TickCtx }).ctx(0, 1);
  (t as unknown as { tickLoad(gdt: number, c: TickCtx): void }).tickLoad(c.gdt, ctx);

  return {
    left: t.wagons.map((x) => x.amount),
    landmark: c.landmark - landmark,
    research,
    contract: contract.delivered,
    stored: dock.get('coal') - stored,
    sold,
    fields: r.fields,
    done: r.done,
  };
}

describe('goods handed over at a station in reach of a Laboratory', () => {
  it('what leaves the train is what the takers took, none twice, none negative', () => {
    let sales = 0;
    let finished = 0;
    forAll(
      gen,
      (c) => {
        const o = run(c);
        const total = c.wagons.reduce((a, b) => a + b, 0);
        const out = total - o.left.reduce((a, b) => a + b, 0);
        const takers = [o.landmark, o.research, o.contract, o.stored, o.sold];
        for (const n of [...takers, ...o.left]) expect(n).toBeGreaterThanOrEqual(-1e-9);
        expect(takers.reduce((a, b) => a + b, 0)).toBeCloseTo(out, 6);
        // what the fields gained is what research took: a finished one had all it missed
        let gained = 0;
        RESEARCH_FIELDS.forEach((x, i) => {
          const f = c.fields[i];
          if (!f) return;
          const now = o.fields[x];
          if (now.finished) gained += f.missing;
          else {
            expect(now.got).toBeLessThanOrEqual(now.need + 1e-9);
            gained += now.got - f.got;
          }
          if (!f.on) expect([now.finished, now.got]).toEqual([0, f.got]);
          finished += now.finished;
        });
        expect(gained).toBeCloseTo(o.research, 6);
        if (o.sold > 0) sales++;
      },
      { seeds: Array.from({ length: 150 }, (_, i) => i + 1) },
    );
    expect(sales).toBeGreaterThan(5);
    expect(finished).toBeGreaterThan(20);
    // 150 small worlds: about 2 s alone
  }, 40_000);

  it('with time for the whole train, each taker gets its share in order', () => {
    forAll(
      (rng) => ({ ...gen(rng), gdt: 1e7 }),
      (c) => {
        const o = run(c);
        // overflow and cranes are read from the research that is done, which a finished card keeps
        let left = c.wagons.reduce((a, b) => a + b, 0);
        const take = (n: number) => {
          const k = Math.min(left, n);
          left -= k;
          return k;
        };
        const short = c.fields.reduce((a, f) => a + (f?.on ? f.missing : 0), 0);
        const expected = {
          landmark: take(c.landmark),
          research: take(short),
          contract: take(c.contract),
          stored: take(c.room),
          sold: c.overflow ? take(left) : 0,
        };
        for (const [k, v] of Object.entries(expected))
          expect(o[k as keyof typeof expected], k).toBeCloseTo(v, 6);
        expect(o.left.reduce((a, b) => a + b, 0)).toBeCloseTo(left, 6);
      },
      { seeds: Array.from({ length: 150 }, (_, i) => i + 1) },
    );
    // 150 small worlds: about 2 s alone
  }, 40_000);
});
