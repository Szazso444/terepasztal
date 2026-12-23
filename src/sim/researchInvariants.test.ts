// Research over any run of choices, deliveries, age changes and reloads: the offers, the save, the
// price and that a game without a finished card is a game without research.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Rng } from '../engine/rng';
import { forAll, shrinkArray } from '../testing/property';
import { line, simWorld, station } from '../testing/simWorld';
import { shownAge } from './ages';
import type { Building } from './buildings';
import {
  OFFER_SIZE,
  REPEAT,
  RESEARCH,
  RESEARCH_CARDS,
  Research,
  type Offer,
  type ResearchJSON,
} from './research';
import {
  RESEARCH_FIELDS,
  RESEARCH_IDS,
  climbSpeedFactor,
  hasResearch,
  isMarketDay,
  researchMul,
  setResearchEffects,
} from './researchEffects';
import { DEFAULT_RULES, RULE_META, rules } from './rules';
import { MIGRATIONS, SAVE_VERSION, migrate, type SaveGame } from './save';
import { STATION_DEFS, type Station } from './stations';
import { setSupplyMode } from './supply';
import { Train, type DeliveryEvent } from './trains';
import { shutByWork } from './upgrade';
import { Weather, productionMul } from './weather';
import { content } from '../data/content';
import { Rng as Random } from '../engine/rng';
import { Terrain } from '../world/tiles';
import { pieceCost } from '../world/track';

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setSupplyMode('full');
  setResearchEffects();
});
afterEach(() => {
  setResearchEffects();
  setSupplyMode('full');
  Object.assign(rules, DEFAULT_RULES);
});

const SHOWN = [0, 1, 2, 4];
const lab = { id: 'laboratory', x: 10, y: 10, acc: 0, rot: 0, active: false } as Building;
const at = { x: 14, y: 10, w: 1, h: 1 } as Station;
const bring = (cargo: string, amount: number): DeliveryEvent => ({
  cargo,
  amount,
  origin: 1,
  station: at,
  train: {} as Train,
});

function registry(s: { seed: number; tier: number; residents: number }) {
  return new Research({
    seed: () => s.seed,
    tier: () => s.tier,
    residents: () => s.residents,
    buildings: () => [lab],
  });
}

type Op =
  | { op: 'pick'; field: number; which: number }
  | { op: 'bring'; field: number; share: number }
  | { op: 'switch'; field: number }
  | { op: 'age' }
  | { op: 'reload' };
interface Run {
  seed: number;
  residents: number;
  ops: Op[];
}

const genRun = (rng: Rng): Run => ({
  seed: rng.int(0, 1_000_000),
  residents: rng.int(0, 5000),
  ops: Array.from({ length: rng.int(20, 220) }, (): Op => {
    const field = rng.int(0, 2);
    const k = rng.int(0, 19);
    if (k < 8) return { op: 'pick', field, which: rng.int(0, 3) };
    if (k < 15) return { op: 'bring', field, share: [0.3, 0.5, 1, 1, 5][rng.int(0, 4)] };
    if (k < 17) return { op: 'switch', field };
    if (k < 18) return { op: 'age' };
    return { op: 'reload' };
  }),
});

/** What must hold of the registry at any moment. */
function check(r: Research, tier: number) {
  expect(new Set(r.done).size, 'a card done twice').toBe(r.done.length);
  for (const field of RESEARCH_FIELDS) {
    const f = r.fields[field];
    const deck = r.deck(field).map((c) => c.id);
    expect(f.offer.length).toBeLessThanOrEqual(OFFER_SIZE);
    expect(new Set(f.offer).size, 'a card offered twice').toBe(f.offer.length);
    if (f.card) {
      expect(f.offer, 'an offer beside a card at work').toEqual([]);
      expect(r.done).not.toContain(f.card);
      expect(f.need).toBeGreaterThanOrEqual(1);
      expect(f.got).toBeGreaterThanOrEqual(0);
      expect(f.got).toBeLessThan(f.need);
      continue;
    }
    if (f.offer.includes(REPEAT)) {
      expect(f.offer, 'the repeatable comes alone').toEqual([REPEAT]);
      expect(deck, 'the repeatable while cards are left').toEqual([]);
    } else {
      for (const o of f.offer) {
        const card = RESEARCH_CARDS.find((c) => c.id === o)!;
        expect(card.field).toBe(field);
        expect(card.age).toBeLessThanOrEqual(shownAge(tier));
        expect(r.done).not.toContain(o);
      }
      expect(f.offer.length, 'offer short of the deck').toBe(Math.min(OFFER_SIZE, deck.length));
    }
    if (!deck.length) expect(f.offer).toEqual(f.repeats < RESEARCH.repeatMax ? [REPEAT] : []);
  }
}

/** Plays the ops; a `reload` swaps in a registry loaded from the save's JSON text. */
function play(run: Run, reloads: boolean, each: (r: Research, tier: number) => void) {
  setResearchEffects();
  const s = { seed: run.seed, tier: 0, residents: run.residents };
  let r = registry(s);
  r.load();
  each(r, s.tier);
  for (const o of run.ops) {
    if (o.op === 'age') {
      s.tier = SHOWN[Math.min(SHOWN.length - 1, SHOWN.indexOf(s.tier) + 1)];
      r.deal();
    } else if (o.op === 'reload') {
      if (!reloads) continue;
      const saved = JSON.parse(JSON.stringify(r.toJSON())) as ResearchJSON;
      const effects = () => [...RESEARCH_IDS.map(hasResearch), ...RESEARCH_FIELDS.map(researchMul)];
      const before = effects();
      setResearchEffects();
      r = registry(s);
      r.load(saved);
      expect(r.toJSON()).toEqual(saved);
      expect(effects()).toEqual(before);
    } else {
      const field = RESEARCH_FIELDS[o.field];
      const f = r.fields[field];
      if (o.op === 'switch') r.setOn(field, !f.on);
      else if (o.op === 'pick') {
        const card = f.offer[o.which];
        if (card) expect(r.pick(field, card)).toBe(true);
        // a card that is not on offer cannot be started
        const other = RESEARCH_CARDS.find((c) => !r.fields[field].offer.includes(c.id))!.id;
        const was = JSON.stringify(r.toJSON());
        expect(r.pick(field, other)).toBe(false);
        expect(JSON.stringify(r.toJSON())).toBe(was);
      } else if (f.card) r.credit(bring(f.cargo, (f.need - f.got) * o.share));
    }
    each(r, s.tier);
  }
  return { r, s };
}

/** Switch on, pick and pay until nothing is left, avoiding `spare` as long as another is offered. */
function drain(r: Research, spare?: Offer) {
  for (const field of RESEARCH_FIELDS) {
    r.setOn(field, true);
    for (let i = 0; i < 100; i++) {
      const f = r.fields[field];
      if (!f.card) {
        const card = f.offer.find((o) => o !== spare) ?? f.offer[0];
        if (!card) break;
        r.pick(field, card);
      }
      r.credit(bring(f.cargo, f.need - f.got));
    }
    expect(r.fields[field], `${field} could not be finished`).toMatchObject({
      card: null,
      offer: [],
      repeats: RESEARCH.repeatMax,
    });
  }
}

const opts = {
  seeds: Array.from({ length: 80 }, (_, i) => i + 1),
  shrink: function* (run: Run) {
    for (const ops of shrinkArray(run.ops)) yield { ...run, ops };
  },
  shrinkBudget: 200,
};

describe('the offers over any run of choices and ages', () => {
  it('never offers a card twice or after it is done, and loses none', () => {
    let finished = 0;
    forAll(
      genRun,
      (run) => {
        const { r, s } = play(run, false, check);
        finished += r.done.length;
        s.tier = 4;
        r.deal();
        // the card passed over as long as there is another choice still comes, and can be done
        const spare = RESEARCH_CARDS[run.seed % RESEARCH_CARDS.length].id;
        drain(r, spare);
        check(r, s.tier);
        expect([...r.done].sort()).toEqual(RESEARCH_CARDS.map((c) => c.id).sort());
      },
      opts,
    );
    expect(finished).toBeGreaterThan(100);
    // 80 runs of up to 220 steps: about 2 s alone
  }, 40_000);

  it('a reload at any moment changes neither the state nor what comes after', () => {
    forAll(
      genRun,
      (run) => {
        const trace = (reloads: boolean) => {
          const out: string[] = [];
          let step = 0;
          // a reload adds no step of its own to the run without it
          const ops = reloads
            ? run.ops.flatMap((o): Op[] => (o.op === 'reload' ? [o] : [o, { op: 'reload' }]))
            : run.ops.filter((o) => o.op !== 'reload');
          play({ ...run, ops }, reloads, (r) => {
            const i = step++;
            if (!reloads || i === 0 || ops[i - 1].op !== 'reload')
              out.push(JSON.stringify(r.toJSON()));
          });
          return out;
        };
        expect(trace(true)).toEqual(trace(false));
      },
      { ...opts, seeds: opts.seeds.slice(0, 40) },
    );
    // 40 runs, a reload after every step: about 2 s alone
  }, 40_000);
});

/** Values a damaged or foreign file may hold where a number, a name or a list was. */
const BROKEN: unknown[] = [
  -1,
  -1e9,
  0,
  1e-9,
  0.5,
  1e9,
  null,
  NaN,
  '',
  '7',
  'gone_card',
  'repeat',
  'ballast',
  true,
  [],
  {},
  ['gone_card', 'ballast', 'ballast', null],
];

/** A save of a played game with a few of its values, at any depth, swapped or taken away. */
function damaged(rng: Rng): unknown {
  const { r } = play(genRun(rng), false, () => {});
  const j = JSON.parse(JSON.stringify(r.toJSON()));
  j.fromAnotherBuild = { x: 1 };
  j.fields.track.colour = 'red';
  j.fields.harbour = { card: 'gone_card' };
  const spots: [Record<string, unknown>, string][] = [];
  const walk = (o: unknown) => {
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      spots.push([o as Record<string, unknown>, k]);
      walk(v);
    }
  };
  walk(j);
  for (let n = rng.int(1, 8); n > 0; n--) {
    const [o, k] = spots[rng.int(0, spots.length - 1)];
    if (rng.int(0, 5) === 0) delete o[k];
    else o[k] = BROKEN[rng.int(0, BROKEN.length - 1)];
  }
  return JSON.parse(JSON.stringify(j));
}

/** Every field of a loaded registry can be finished to its end. */
function playable(json: unknown) {
  const r = registry({ seed: 3, tier: 4, residents: 100 });
  r.load(json as ResearchJSON);
  for (const field of RESEARCH_FIELDS) {
    const f = r.fields[field];
    for (const n of [f.need, f.got, f.finished, f.repeats]) {
      expect(Number.isFinite(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(0);
    }
    r.setOn(field, true);
    if (!f.card && f.offer[0]) expect(r.pick(field, f.offer[0])).toBe(true);
    const now = r.fields[field];
    if (!now.card) continue;
    const before = now.finished;
    expect(now.got, 'a card with nothing left to bring stays at work').toBeLessThan(now.need);
    r.credit(bring(now.cargo, now.need - now.got));
    expect(r.fields[field].finished).toBe(before + 1);
  }
}

describe('loading what another build or a damaged file holds', () => {
  it('a damaged save loads without a throw', () => {
    forAll(damaged, (j) => {
      const r = registry({ seed: 3, tier: 4, residents: 100 });
      r.load(j as ResearchJSON);
      JSON.stringify(r.toJSON());
    });
    // 100 played and damaged saves: about 1 s alone
  }, 20_000);

  it('a save of version 37 gets the first cards', () => {
    expect(MIGRATIONS.some((m) => m.from === 37)).toBe(true);
    const j = migrate({ version: 37, mode: 'hard', rules: {} } as unknown as SaveGame);
    expect(j.version).toBe(SAVE_VERSION);
    const r = registry({ seed: 1, tier: 0, residents: 100 });
    r.load(j.research);
    check(r, 0);
    expect(r.waiting()).toEqual([...RESEARCH_FIELDS]);
    playable(j.research);
  });

  it('a card the game no longer has is let go of, and the field goes on', () => {
    playable({
      done: ['gone_card'],
      passed: { gone_card: 3 },
      fields: {
        track: { card: 'gone_card', cargo: 'iron', need: 10, got: 2 },
        machine: { offer: ['gone_card'] },
      },
    });
  });

  it('a card saved with all it needs can still be finished', () => {
    playable({
      done: [],
      passed: {},
      fields: { track: { card: 'ballast', cargo: 'stone', need: 10, got: 10 } },
    });
  });
});

describe('the price', () => {
  const residents = [0, 1, 30, 120, 350, 850, 1600, 2400, 3500, 10_000, 1_000_000];
  const meta = RULE_META.find((m) => m.key === 'researchCostMul')!;
  const muls = [meta.min, 0.5, 1, 1.35, 2, meta.max];
  /** `sizeOf`: the residents of a town in an age, from the number the row is for. */
  const table = (sizes = residents, sizeOf = (n: number, _tier: number) => n) => {
    const out: { key: string; amounts: number[]; cargo: string[] }[] = [];
    for (const mode of ['simple', 'full'] as const)
      for (const n of sizes)
        for (const mul of muls)
          for (const first of [true, false])
            for (const field of RESEARCH_FIELDS) {
              setSupplyMode(mode);
              rules.researchCostMul = mul;
              const rows = SHOWN.map((tier) => {
                const r = registry({ seed: 1, tier, residents: sizeOf(n, tier) });
                r.fields[field].finished = first ? 0 : 1;
                return r.price(field);
              });
              out.push({
                key: `${mode} ${field} residents ${n} mul ${mul} first ${first}`,
                amounts: rows.map((p) => p.amount),
                cargo: rows.map((p) => p.cargo),
              });
            }
    return out;
  };

  it('is finite, whole and at least 1 for any town and any setting', () => {
    for (const row of table())
      for (const a of row.amounts) {
        expect(Number.isInteger(a), row.key).toBe(true);
        expect(a, row.key).toBeGreaterThanOrEqual(1);
      }
  });

  // the size counts against the age's usual number, so the towns compared are as big for their age;
  // one that stands still while the age moves on pays a little less, as a small network should
  it('does not fall from one age to the next while the good stays the same', () => {
    const falls = table([0, 0.2, 0.5, 1, 1.7, 4, 100], (n, tier) =>
      Math.round(n * RESEARCH.ages[tier].residents),
    ).flatMap((row) =>
      row.amounts
        .slice(1)
        .flatMap((a, i) =>
          row.cargo[i] === row.cargo[i + 1] && a < row.amounts[i]
            ? [`${row.key}: ${row.cargo[i]} ${row.amounts[i]} (age ${SHOWN[i]}) -> ${a}`]
            : [],
        ),
    );
    expect(falls.slice(0, 8)).toEqual([]);
  });
});

/** What the rules a card changes read now. */
function readings() {
  const weather = new Weather(new Random(1));
  weather.visible = 1;
  weather.kind = 'rain';
  const w = simWorld({ terrain: 'grass', size: 32 });
  w.economy.tier = 5;
  w.builder.free = true;
  line(w, 2, 10, 20);
  const s = station(w, 'quarry', 12, 9);
  s.work = { to: s.level + 1 } as typeof s.work;
  w.builder.free = false;
  const piece = w.track.get(5, 10)!;
  const forest = simWorld({ terrain: 'grass', size: 32 });
  forest.map.terrain.fill(Terrain.Forest);
  const train = new Train(
    ['mallard', 'mallard', 'f7'].map((id, i) => ({
      uid: i + 1,
      level: 1,
      def: content.locomotives.find((d) => d.id === id)!,
    })),
  );
  return {
    ids: RESEARCH_IDS.map(hasResearch),
    muls: RESEARCH_FIELDS.map(researchMul),
    weather: weather.speedFactor(),
    harvest: STATION_DEFS.map((d) => productionMul(d.id, 'winter')),
    climb: climbSpeedFactor(),
    market: [isMarketDay(6), w.trade.sellPrice('coal'), w.trade.spotQuote('coal').sell],
    refund: w.builder.refundFor(piece),
    list: pieceCost(piece.kind, piece.cls),
    trail: forest.builder.terrainMul(3, 3, { cls: 'narrow' }),
    shut: [s.closed, shutByWork(s.work, s.level)],
    tanks: [train.coalCap, train.waterCap, train.coalRate, train.waterRate, train.oilRate],
  };
}

describe('a game without finished research', () => {
  it('reads every rule as before, and keeps nothing of the game before it', () => {
    const fresh = readings();
    expect(fresh.ids.every((x) => !x)).toBe(true);
    expect(fresh.muls).toEqual([1, 1, 1]);
    const next: [string, () => void][] = [
      ['new game', () => registry({ seed: 2, tier: 0, residents: 1 }).load()],
      ['save without research', () => registry({ seed: 2, tier: 0, residents: 1 }).load(null)],
      ['reset', () => setResearchEffects()],
    ];
    for (const [name, start] of next) {
      const r = registry({ seed: 1, tier: 4, residents: 100 });
      r.load();
      drain(r);
      const all = readings();
      // every card is on and seen by the rules, so the comparison below has something to lose
      expect(all.ids.every(Boolean)).toBe(true);
      for (const k of ['muls', 'weather', 'climb', 'tanks', 'shut', 'trail'] as const)
        expect(all[k], k).not.toEqual(fresh[k]);
      start();
      expect(readings(), name).toEqual(fresh);
    }
  }, 20_000);
});
