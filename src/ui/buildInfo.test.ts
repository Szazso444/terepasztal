import { describe, it, expect, beforeEach } from 'vitest';
import { simWorld, line, station, type SimWorld } from '../testing/simWorld';
import { depotWith } from '../testing/storeFixtures';
import { rules, DEFAULT_RULES } from '../sim/rules';
import { setSupplyMode } from '../sim/supply';
import { stationDef } from '../sim/stations';
import { Terrain } from '../world/tiles';
import { STR } from '../strings';
import type { RunPlan, RunStep } from './autoCrossing';
import { paymentOf, recipeBatches, runView } from './buildInfo';
import { stripRich } from './resTokens';

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setSupplyMode('simple');
});

/** A tree in reach of the site: a lumber yard with none is refused, whatever it could pay. */
function plantInReach(w: SimWorld, at: { x: number; y: number }) {
  w.map.terrain[(at.y - 3) * w.map.w + at.x] = Terrain.Forest;
}

/**
 * A lumber yard's site on forest beside a line, where placing it costs more than its listed price:
 * a near depot holding the listed price exactly, and a farther one, still in reach, holding plenty.
 */
function forestSite() {
  const w = simWorld({ terrain: 'grass', size: 96, supply: 'full' });
  for (let i = 0; i < w.regions.unlocked.length; i++) w.regions.own(i);
  line(w, 2, 30, 90);
  const at = { x: 40, y: 29 };
  w.map.terrain[at.y * w.map.w + at.x] = Terrain.Forest;
  plantInReach(w, at);
  const listed = stationDef('lumber').cost;
  const near = depotWith(w, { ...listed }, { x: 36, y: 22 });
  const far = depotWith(w, { wood: 500, stone: 500 }, { x: 60, y: 22 });
  return { w, at, listed, near, far };
}

describe("the build card's payment", () => {
  it('names the store that pays the price placing costs there, not the nearest that holds the list', () => {
    const { w, at, listed, near, far } = forestSite();
    const check = w.builder.checkStation(at.x, at.y, 'lumber');
    expect(check.ok).toBe(true);
    // the forest makes the real price more than the list, which the near depot alone holds
    expect(near.canAfford(check.cost)).toBe(false);
    expect(near.canAfford(listed)).toBe(true);
    expect(w.builder.payerAt(listed, at.x, at.y)?.key).toBe(near.key);
    expect(check.payer).toBe(far.key);
    expect(paymentOf(w.builder, { check, at })).toEqual({
      ok: true,
      text: STR.build.paidFrom(w.stores.label(far)),
      short: [],
    });
  });

  it('gives the refusal with the real amounts when no store in reach holds that price', () => {
    const { w, at, near, far } = forestSite();
    far.amounts.clear();
    const check = w.builder.checkStation(at.x, at.y, 'lumber');
    expect(check.ok).toBe(false);
    const pay = paymentOf(w.builder, { check, at })!;
    expect(pay.ok).toBe(false);
    // the goods it names are chips, which read as the same words
    expect(stripRich(pay.text)).toBe(check.reason);
    expect(pay.text).not.toContain('Paid from');
    expect(pay.short.sort()).toEqual(Object.keys(near.missing(check.cost)).sort());
    expect(pay.short.length).toBeGreaterThan(0);
  });

  it('says nothing of a refusal for another reason, of free work, or with nothing under the pointer', () => {
    const { w, at } = forestSite();
    // a depot's tile: occupied, whatever the stores hold
    const occupied = w.builder.checkStation(36, 22, 'lumber');
    expect(occupied.ok).toBe(false);
    expect(paymentOf(w.builder, { check: occupied, at: { x: 36, y: 22 } })).toBeNull();
    w.builder.free = true;
    const free = w.builder.checkStation(at.x, at.y, 'lumber');
    expect(paymentOf(w.builder, { check: free, at })).toBeNull();
    expect(paymentOf(w.builder, null)).toBeNull();
  });
});

describe("the build card's payment with a global stock", () => {
  /** The forest site on Normal, a world whose stock holds `stock`. */
  function stockSite(stock: Record<string, number>) {
    const w = simWorld({ terrain: 'grass', size: 96, supply: 'full', mode: 'normal' });
    for (let i = 0; i < w.regions.unlocked.length; i++) w.regions.own(i);
    line(w, 2, 30, 90);
    // the depot gives the stock its room, and puts it on the registry's list
    station(w, 'depot', 6, 24);
    const at = { x: 40, y: 29 };
    plantInReach(w, at);
    for (const [id, n] of Object.entries(stock)) w.stores.global.amounts.set(id, n);
    return { w, at };
  }

  it('names the stock as the payer, wherever the work is', () => {
    const { w, at } = stockSite({ wood: 500, stone: 500 });
    const check = w.builder.checkStation(at.x, at.y, 'lumber');
    expect(check.ok).toBe(true);
    expect(paymentOf(w.builder, { check, at })).toEqual({
      ok: true,
      text: STR.build.paidFrom(STR.stores.global),
      short: [],
    });
  });

  it('gives the shortfall of the stock when it cannot pay', () => {
    const { w, at } = stockSite({ wood: 1 });
    const check = w.builder.checkStation(at.x, at.y, 'lumber');
    expect(check.ok).toBe(false);
    const pay = paymentOf(w.builder, { check, at })!;
    expect(pay.ok).toBe(false);
    // the goods it names are chips, which read as the same words
    expect(stripRich(pay.text)).toBe(check.reason);
    expect(pay.text).toContain(STR.build.noStock('').trim());
    expect(pay.short.sort()).toEqual(Object.keys(w.stores.global.missing(check.cost)).sort());
    expect(pay.short.length).toBeGreaterThan(0);
  });
});

describe('the run on the build card', () => {
  const step = (x: number, over: Partial<RunStep> = {}): RunStep => ({
    x,
    y: 0,
    item: { kind: 'straight', cls: 'branch' },
    rot: 1,
    ok: true,
    cost: { wood: 1 },
    ...over,
  });
  const plan = (steps: RunStep[], over: Partial<RunPlan> = {}): RunPlan => ({
    steps,
    end: steps.length,
    cost: { wood: steps.length },
    crossings: 0,
    curves: 0,
    straights: steps.length,
    ...over,
  });

  it('counts the tiles the run lays and hands on its cost', () => {
    const view = runView(plan([step(1), step(2), step(3)]));
    expect(view).toEqual({ tiles: 3, curves: 0, cost: { wood: 3 } });
  });
  it('leaves out what stands already, what is refused and what lies past where it stops', () => {
    const steps = [step(1), step(2, { stands: true }), step(3, { ok: false }), step(4), step(5)];
    expect(runView(plan(steps, { end: 4 })).tiles).toBe(2);
  });
  it('counts a curve by its footprint, and as a curve', () => {
    const curve = step(5, { item: { kind: 'curve', cls: 'branch' } });
    const view = runView(plan([step(1), curve], { curves: 1, straights: 1 }));
    expect(view.curves).toBe(1);
    expect(view.tiles).toBeGreaterThan(2);
  });
});

describe('the rate on the build card', () => {
  it('is the batches a week as the tuning runs them', () => {
    expect(recipeBatches(60)).toBe(60);
    rules.productionMul = 1.5;
    expect(recipeBatches(60)).toBe(90);
  });
});
