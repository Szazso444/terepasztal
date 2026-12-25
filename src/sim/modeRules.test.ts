import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RULES,
  MODE_RULES,
  RULE_META,
  modeRules,
  resetRules,
  rulesFrom,
  setRules,
  type Rules,
} from './rules';
import { GAME_MODES, setGameMode, type GameMode } from './gameMode';
import { scaleGoal } from './ages';
import { startStock } from './step';
import { content } from '../data/content';
import { ENGLISH } from '../strings';
import { HU } from '../data/strings.hu';

/** each row of the difficulty table: the rule, and whether a higher value makes the game harder */
const ROWS: { key: keyof Rules; harder: 'up' | 'down' }[] = [
  { key: 'startMoney', harder: 'down' },
  { key: 'payoutMul', harder: 'down' },
  { key: 'failPenaltyMul', harder: 'up' },
  { key: 'deadlineMul', harder: 'down' },
  { key: 'eventRateMul', harder: 'up' },
  { key: 'eventLossMul', harder: 'up' },
  { key: 'eventFailFine', harder: 'up' },
  { key: 'trackWearMul', harder: 'up' },
  { key: 'trackRepairPrice', harder: 'up' },
  { key: 'runningCostMul', harder: 'up' },
  { key: 'startSuppliesMul', harder: 'down' },
  { key: 'ageGoalMul', harder: 'up' },
];

describe('what a new game of each difficulty starts with', () => {
  it('is the shipped rules, then the mode table, for every row', () => {
    for (const mode of GAME_MODES) {
      const r = modeRules(mode);
      for (const { key } of ROWS) {
        const want = MODE_RULES[mode][key] ?? DEFAULT_RULES[key];
        expect(r[key], `${mode}.${String(key)}`).toBe(want);
      }
      // nothing outside the table moves
      for (const k of Object.keys(DEFAULT_RULES) as (keyof Rules)[])
        if (!(k in MODE_RULES[mode])) expect(r[k], `${mode}.${String(k)}`).toBe(DEFAULT_RULES[k]);
    }
  });

  it('keeps the ratios of the table around Normal', () => {
    const n = modeRules('normal');
    const e = modeRules('easy');
    const h = modeRules('hard');
    expect(n.startMoney).toBe(15000);
    expect(e.startMoney / n.startMoney).toBe(1.5);
    expect(h.startMoney / n.startMoney).toBeCloseTo(0.625, 1);
    expect(e.payoutMul / n.payoutMul).toBe(1.5);
    expect(h.payoutMul / n.payoutMul).toBe(0.75);
    expect(e.failPenaltyMul).toBe(0);
    expect(h.failPenaltyMul / n.failPenaltyMul).toBe(2);
    expect(e.deadlineMul / n.deadlineMul).toBe(1.5);
    expect(h.deadlineMul / n.deadlineMul).toBeCloseTo(0.8, 10);
    expect(e.eventRateMul / n.eventRateMul).toBe(0.5);
    expect(h.eventRateMul / n.eventRateMul).toBe(1.5);
    expect(e.eventLossMul).toBe(0);
    expect(h.eventFailFine).toBeGreaterThan(0);
    expect([e.trackWearMul, n.trackWearMul, h.trackWearMul]).toEqual([0.5, 1, 1.5]);
    expect([e.trackRepairPrice, n.trackRepairPrice, h.trackRepairPrice]).toEqual([0.2, 0.4, 0.6]);
    expect([e.runningCostMul, n.runningCostMul, h.runningCostMul]).toEqual([0.175, 0.25, 0.3]);
    expect(e.startSuppliesMul / n.startSuppliesMul).toBe(2);
    expect([e.ageGoalMul, n.ageGoalMul, h.ageGoalMul]).toEqual([0.7, 1, 1.3]);
  });

  it('is never easier on a harder mode, on any row', () => {
    const order: GameMode[] = ['easy', 'normal', 'hard'];
    for (const { key, harder } of ROWS)
      for (let i = 1; i < order.length; i++) {
        const soft = modeRules(order[i - 1])[key];
        const hard = modeRules(order[i])[key];
        if (harder === 'up')
          expect(hard, `${order[i]}.${String(key)}`).toBeGreaterThanOrEqual(soft);
        else expect(hard, `${order[i]}.${String(key)}`).toBeLessThanOrEqual(soft);
      }
  });

  it('takes every value inside the range its tuning row allows', () => {
    for (const mode of GAME_MODES)
      for (const [k, v] of Object.entries(MODE_RULES[mode])) {
        const meta = RULE_META.find((m) => m.key === k)!;
        expect(meta, k).toBeDefined();
        expect(v).toBeGreaterThanOrEqual(meta.min);
        expect(v).toBeLessThanOrEqual(meta.max);
      }
  });

  it('starts Easy with twice the coal and water and no wheat, and the same material as Hard', () => {
    const stockOf = (m: GameMode) => {
      setRules(modeRules(m));
      setGameMode(m);
      return startStock();
    };
    try {
      // Normal holds more building material (`GROUND_STRAIGHTS`), so Easy is held against Hard
      const base = stockOf('hard');
      const easy = stockOf('easy');
      expect(easy.coal).toBe(base.coal * 2);
      expect(easy.water).toBe(base.water * 2);
      // the shared pile feeds the contract trains: 300 wheat there paid for a dozen contracts
      expect(base.wheat).toBeGreaterThan(0);
      expect(easy.wheat).toBe(0);
      expect(easy.wood).toBe(base.wood);
      const { wood, stone, iron, ...supplies } = stockOf('normal');
      expect([wood > base.wood, stone > base.stone, iron > base.iron]).toEqual([true, true, true]);
      expect(base).toMatchObject(supplies);
    } finally {
      resetRules();
      setGameMode('hard');
    }
  });

  it('scales an age goal by the mode, as a whole number', () => {
    for (const mode of GAME_MODES)
      for (const t of [1, 3, 10, 150000]) {
        const s = scaleGoal(t, modeRules(mode).ageGoalMul);
        expect(Number.isInteger(s)).toBe(true);
        expect(s).toBeGreaterThanOrEqual(1);
      }
    expect(scaleGoal(10)).toBe(10);
  });
});

describe('the difficulty cards say what the rules do', () => {
  const pct = (x: number) => Math.round(Math.abs(x - 1) * 100) + '%';
  const n = modeRules('normal');
  /**
   * The figures each line of a card's "what it changes" must carry, by line, from the rules: the
   * percentages as written (a change against Normal's rule, the repair price as a share of the
   * build price) and the start money.
   */
  function figures(mode: GameMode): string[][] {
    const r = modeRules(mode);
    const vs = (k: keyof Rules) => pct((r[k] as number) / (n[k] as number));
    const rows: string[][] = [[], [], [], [], [], [], [], []];
    // the last two lines of a card: what a missed deadline costs, and the price of the land
    const fine = Math.round(content.contracts.failFine * r.failPenaltyMul * 100);
    if (mode === 'easy') {
      rows[1] = [vs('payoutMul'), vs('deadlineMul')];
      rows[4] = [vs('runningCostMul')];
      rows[5] = [vs('ageGoalMul')];
      // Easy: a miss costs nothing, so the line carries no percentage
      expect(fine).toBe(0);
    } else if (mode === 'hard') {
      rows[1] = [vs('payoutMul'), vs('deadlineMul')];
      rows[2] = [vs('eventRateMul')];
      rows[3] = [vs('trackWearMul'), Math.round(r.trackRepairPrice * 100) + '%'];
      rows[4] = [vs('runningCostMul')];
      rows[5] = [vs('ageGoalMul')];
      rows[6] = [fine + '%'];
    } else {
      rows[3] = [Math.round(r.trackRepairPrice * 100) + '%'];
      rows[5] = [fine + '%'];
    }
    return rows;
  }
  const grouped = (v: number, sep: string) => String(v).replace(/\B(?=(\d{3})+$)/g, sep);

  for (const [lang, strings, sep, lead] of [
    ['English', ENGLISH, ',', '$'],
    ['Hungarian', HU, ' ', ''],
  ] as const)
    it(`puts the figures of the rules on every line of the ${lang} cards, and no other percentage`, () => {
      for (const mode of GAME_MODES) {
        const lines = strings.difficulty[mode].changes;
        const want = figures(mode);
        for (let i = 0; i < lines.length; i++) {
          const found = (lines[i].match(/\d+%/g) ?? []).sort();
          expect(found, `${mode} line ${i + 1}: ${lines[i]}`).toEqual([...want[i]].sort());
        }
        const m = grouped(modeRules(mode).startMoney, sep);
        expect(lines[0], `${mode} start money`).toContain(lead + m);
        // the land price is the rule's, on the last line of the card
        const land = grouped(modeRules(mode).chunkCost, sep);
        expect(lines[lines.length - 1], `${mode} land price`).toContain(lead + land);
        // a card that says cancelling costs half of the fine: the data says so
        if (mode !== 'easy') expect(content.contracts.cancelFineShare).toBe(0.5);
      }
    });

  it('promises the start goods the table gives', () => {
    // Easy: twice the coal and water and no wheat; the others say nothing of goods
    expect(modeRules('easy').startSuppliesMul).toBe(2);
    expect(ENGLISH.difficulty.easy.changes[0]).toMatch(/twice the coal and water/);
    expect(ENGLISH.difficulty.easy.changes[0]).toMatch(/no wheat/);
    expect(HU.difficulty.easy.changes[0]).toMatch(/búza nincs/);
    for (const mode of ['normal', 'hard'] as const)
      expect(ENGLISH.difficulty[mode].changes.join(' ')).not.toMatch(/wheat|coal/);
  });
});

describe('a save from before', () => {
  it('loads with the rules it had, and the rules it never had are neutral', () => {
    const old: Partial<Rules> = { startMoney: 40000, payoutMul: 1, trackRepairPrice: 0.4 };
    const r = rulesFrom(old);
    expect(r.startMoney).toBe(40000);
    expect(r.eventLossMul).toBe(1);
    expect(r.eventFailFine).toBe(0);
    expect(r.startSuppliesMul).toBe(1);
    expect(r.ageGoalMul).toBe(1);
  });

  it('is not given the mode table by loading (only a new game takes it)', () => {
    // rulesFrom is what a save goes through: it never reads MODE_RULES
    expect(rulesFrom({ startMoney: 40000 }).trackRepairPrice).toBe(DEFAULT_RULES.trackRepairPrice);
  });
});
