import { afterEach, describe, expect, it } from 'vitest';
import {
  OFFER_SIZE,
  REPEAT,
  RESEARCH,
  RESEARCH_CARDS,
  Research,
  makerOutput,
  researchProblems,
  type Offer,
} from './research';
import {
  RESEARCH_FIELDS,
  RESEARCH_IDS,
  hasResearch,
  researchMul,
  setResearchEffects,
  type ResearchField,
} from './researchEffects';
import { CARGO } from './cargo';
import { shownAge } from './ages';
import { DEFAULT_RULES, rules, weekSeconds } from './rules';
import { setSupplyMode } from './supply';
import type { Building } from './buildings';
import { STATION_DEFS, weeklyOutput, type Station } from './stations';
import { levelCap } from './levels';
import type { Train, DeliveryEvent } from './trains';

const lab = (x = 10, y = 10, more: Partial<Building> = {}) =>
  ({ id: 'laboratory', x, y, acc: 0, rot: 0, active: false, ...more }) as Building;
const stationAt = (x: number, y: number) => ({ x, y, w: 1, h: 1 }) as Station;
const bring = (cargo: string, amount: number, station = stationAt(14, 10)): DeliveryEvent => ({
  cargo,
  amount,
  origin: 1,
  station,
  train: {} as Train,
});

function world(over: { seed?: number; tier?: number; residents?: number; labs?: Building[] } = {}) {
  const s = { seed: 7, tier: 0, residents: RESEARCH.ages[0].residents, labs: [lab()], ...over };
  const r = new Research({
    seed: () => s.seed,
    tier: () => s.tier,
    residents: () => s.residents,
    buildings: () => s.labs,
  });
  r.load();
  return { s, r };
}
/** Pick the first card of a field and bring all it asks for. */
function finish(r: Research, field: ResearchField, card: Offer = r.fields[field].offer[0]) {
  expect(r.pick(field, card)).toBe(true);
  const { cargo, need } = r.fields[field];
  expect(r.credit(bring(cargo, need))).toBeCloseTo(need, 6);
  return card;
}

afterEach(() => {
  setResearchEffects();
  setSupplyMode('full');
  Object.assign(rules, DEFAULT_RULES);
});

describe('the research table', () => {
  it('names real goods, fields and ages, and every card has its effect', () => {
    expect(
      researchProblems(
        RESEARCH,
        CARGO.map((c) => c.id),
      ),
    ).toEqual([]);
    expect(RESEARCH_CARDS.map((c) => c.id).sort()).toEqual([...RESEARCH_IDS].sort());
    expect(RESEARCH.ages).toHaveLength(6);
  });
  it('asks in each age for goods the running chain makes in that age', () => {
    for (const mode of ['simple', 'full'] as const)
      RESEARCH.ages.forEach((a, age) => {
        for (const x of RESEARCH_FIELDS) {
          const id = mode === 'simple' ? (a[x].simple ?? a[x].cargo) : a[x].cargo;
          const def = CARGO.find((c) => c.id === id)!;
          expect(def.tier ?? 0, `${id} in age ${age}`).toBeLessThanOrEqual(age);
          setSupplyMode(mode);
          expect(makerOutput(id, age), `${id} in age ${age}, ${mode}`).toBeGreaterThan(0);
        }
      });
  });
});

describe("a good's best maker", () => {
  it('is counted at the pace its own station has in the game', () => {
    for (const cargo of ['stone', 'wheat']) {
      const makers = STATION_DEFS.filter(
        (d) => d.terrain && !d.tier && d.produces.some((p) => p.cargo === cargo && p.level === 1),
      );
      expect(makers.length, cargo).toBeGreaterThan(0);
      const level = levelCap(0, 0);
      const best = Math.max(...makers.map((d) => weeklyOutput(level, 1, rules, d.id)));
      expect(makerOutput(cargo, 0), cargo).toBe(best);
    }
  });
});

describe('the offers', () => {
  it('deals up to three different cards of the field, the same ones for the same seed', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const a = world({ seed }).r;
      const b = world({ seed }).r;
      for (const x of RESEARCH_FIELDS) {
        const o = a.fields[x].offer;
        expect(o).toHaveLength(OFFER_SIZE);
        expect(new Set(o).size).toBe(o.length);
        expect(o).toEqual(b.fields[x].offer);
      }
    }
  });
  it('brings every card of the ages so far once, then the repeatable one, up to its limit', () => {
    const { r } = world({ tier: 1 });
    const seen: string[] = [];
    while (!r.fields.track.offer.includes(REPEAT)) seen.push(finish(r, 'track'));
    const all = RESEARCH_CARDS.filter((c) => c.field === 'track' && c.age <= 1).map((c) => c.id);
    expect(seen.sort()).toEqual([...all].sort());
    for (let i = 0; i < RESEARCH.repeatMax; i++) finish(r, 'track', REPEAT);
    expect(r.fields.track.offer).toEqual([]);
    expect(researchMul('track')).toBeGreaterThan(1);
  });
  it('has a new card in every field in each age before the last', () => {
    for (let age = 0; age < RESEARCH.ages.length - 1; age++)
      for (const field of ['track', 'machine', 'town'])
        expect(
          RESEARCH_CARDS.some((c) => c.age === age && c.field === field),
          `${field} in age ${age}`,
        ).toBe(true);
  });
  it('keeps the cards of a later age out until it comes, and then fills the offer up', () => {
    const { s, r } = world();
    finish(r, 'town');
    finish(r, 'town');
    expect(r.fields.town.offer).toHaveLength(1);
    s.tier = 1;
    r.deal();
    expect(r.fields.town.offer).toHaveLength(OFFER_SIZE);
  });
  it('drops the repeatable card from an offer as soon as an age brings real ones', () => {
    const { s, r } = world();
    for (let i = 0; i < 3; i++) finish(r, 'town');
    expect(r.fields.town.offer).toEqual([REPEAT]);
    s.tier = 1;
    r.deal();
    expect(r.fields.town.offer).toHaveLength(OFFER_SIZE);
    expect(r.fields.town.offer).not.toContain(REPEAT);
  });
});

describe('the price', () => {
  it('grows with the square root of the residents, within its limits', () => {
    const at = (residents: number) => {
      const { r } = world({ residents });
      finish(r, 'track');
      return r.price('track').amount;
    };
    const usual = RESEARCH.ages[0].residents;
    expect(at(usual * 2) / at(usual)).toBeCloseTo(Math.SQRT2, 1);
    expect(at(0) / at(usual)).toBeCloseTo(0.5, 1);
    expect(at(usual * 100) / at(usual)).toBeCloseTo(2, 1);
  });
  it('is what the makers of the good turn out in the pace, whatever the content makes a week', () => {
    for (const mode of ['simple', 'full'] as const)
      for (const productionMul of [1, 3])
        RESEARCH.ages.forEach((a, tier) => {
          // a hidden age asks what the age it folds into asks
          if (shownAge(tier) !== tier) return;
          setSupplyMode(mode);
          rules.productionMul = productionMul;
          const { r } = world({ tier, residents: a.residents });
          for (const x of RESEARCH_FIELDS) {
            r.fields[x].finished = 1;
            const { cargo, amount } = r.price(x);
            const minutes =
              ((amount / makerOutput(cargo, tier) / a[x].makers) * weekSeconds()) / 60;
            // within the rounding of a small amount
            expect(
              Math.abs(minutes - RESEARCH.paceMinutes),
              `${x} ${cargo} ${tier} ${mode}`,
            ).toBeLessThan(1.5);
          }
        });
  });
  it('makes the first cards of the fields shorter, each by its own share', () => {
    const { r } = world();
    const full = (x: ResearchField) =>
      (makerOutput(r.price(x).cargo, 0) * RESEARCH.ages[0][x].makers * RESEARCH.paceMinutes * 60) /
      weekSeconds();
    const share = (x: ResearchField) => r.price(x).amount / full(x);
    expect(share('track')).toBeLessThan(share('machine'));
    expect(share('machine')).toBeLessThan(share('town'));
    expect(share('town')).toBeCloseTo(1, 1);
  });
  it('keeps the amount a card was picked at when the town, the age or the rule change', () => {
    const { s, r } = world();
    r.pick('town', r.fields.town.offer[0]);
    const { need, cargo } = r.fields.town;
    s.residents *= 4;
    s.tier = 1;
    rules.researchCostMul = 3;
    r.deal();
    expect(r.fields.town).toMatchObject({ need, cargo });
  });
});

describe('deliveries', () => {
  it('takes what the card misses and no more, and only near a finished laboratory', () => {
    const { s, r } = world();
    r.pick('track', r.fields.track.offer[0]);
    const { cargo, need } = r.fields.track;
    const far = stationAt(10 + 2 + RESEARCH.reach, 10);
    expect(r.wants(stationAt(far.x - 1, 10), cargo)).toBe(need);
    expect(r.wants(far, cargo)).toBe(0);
    expect(r.credit(bring(cargo, need, far))).toBe(0);
    expect(r.wants(stationAt(14, 10), 'water')).toBe(0);
    s.labs = [lab(10, 10, { work: { to: 1 } as Building['work'] })];
    expect(r.wants(stationAt(14, 10), cargo)).toBe(0);
    s.labs = [lab()];
    expect(r.credit(bring(cargo, need + 5))).toBeCloseTo(need, 6);
    expect(r.done).toHaveLength(1);
  });
  it('sends goods two fields ask for to the one furthest from done, then to the other', () => {
    const { r } = world();
    Object.assign(r.fields.track, { card: 'ballast', offer: [], cargo: 'iron', need: 10, got: 6 });
    Object.assign(r.fields.town, {
      card: 'market_day',
      offer: [],
      cargo: 'iron',
      need: 10,
      got: 1,
    });
    expect(r.wants(stationAt(14, 10), 'iron')).toBe(13);
    expect(r.credit(bring('iron', 11))).toBeCloseTo(11, 6);
    expect(r.done).toEqual(['market_day']);
    expect(r.fields.track.got).toBeCloseTo(8, 6);
  });
  it('takes nothing for a field that is switched off', () => {
    const { r } = world();
    r.pick('track', r.fields.track.offer[0]);
    r.setOn('track', false);
    expect(r.wants(stationAt(14, 10), r.fields.track.cargo)).toBe(0);
    expect(r.credit(bring(r.fields.track.cargo, 5))).toBe(0);
  });
  it('switches the effect on before it tells that the card is done', () => {
    const { r } = world();
    let ran = false;
    r.onDone = (e) => (ran = e.card === REPEAT || hasResearch(e.card));
    finish(r, 'machine');
    expect(ran).toBe(true);
  });
});

describe('the save', () => {
  it('comes back as it was, effects included, and deals the same cards after it', () => {
    const { r } = world({ tier: 1 });
    finish(r, 'track');
    r.pick('machine', r.fields.machine.offer[1]);
    r.credit(bring(r.fields.machine.cargo, 3));
    r.setOn('town', false);
    const saved = JSON.parse(JSON.stringify(r.toJSON()));
    const b = world({ tier: 1 }).r;
    expect(hasResearch(r.done[0] as never)).toBe(false);
    b.load(saved);
    expect(b.toJSON()).toEqual(saved);
    expect(hasResearch(r.done[0] as never)).toBe(true);
    expect(finish(b, 'track')).toBe(finish(r, 'track'));
    expect(b.fields.track.offer).toEqual(r.fields.track.offer);
  });
  it('takes nonsense and cards the game no longer has without harm', () => {
    const { r } = world();
    r.load({
      done: ['gone', 'ballast', 4] as string[],
      passed: { ballast: -1, gone: NaN },
      fields: {
        track: { card: 'gone' as Offer, cargo: 'iron', need: 10, got: 2 },
        machine: { card: 'wood_firing', cargo: 'coal', need: 0 },
        town: { offer: ['ballast', 'market_day', 'market_day'] },
      },
    });
    expect(r.fields.track.card).toBeNull();
    expect(r.fields.machine.card).toBeNull();
    expect(new Set(r.fields.town.offer).size).toBe(OFFER_SIZE);
    expect(r.fields.track.offer).not.toContain('ballast');
    expect(r.done).toContain('gone');
  });
  it('a new game knows nothing of the one before it', () => {
    const { r } = world();
    const id = finish(r, 'track');
    expect(hasResearch(id as never)).toBe(true);
    world();
    expect(hasResearch(id as never)).toBe(false);
  });
});
