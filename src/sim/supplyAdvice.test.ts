import { Terrain } from '../world/tiles';
import { afterEach, describe, it, expect } from 'vitest';
import { line, simWorld, station, type SimWorld } from '../testing/simWorld';
import { Rng } from '../engine/rng';
import { content } from '../data/content';
import { GAME_MODES, supplyOfMode, type GameMode } from './gameMode';
import { rules } from './rules';
import { STATION_DEFS, resetStationIds } from './stations';
import { goalMakers, supplyAdvice, type Fix } from './supplyAdvice';
import { emptyGoal, goalPlan } from './trainGoal';

const before = { ...rules };
afterEach(() => Object.assign(rules, before));

const GOODS = ['iron', 'wood', 'stone', 'coal'];

function world(mode: GameMode): SimWorld {
  const w = simWorld({ terrain: 'grass', size: 64, mode, supply: supplyOfMode(mode) });
  line(w, 8, 30, 50);
  station(w, 'depot', 51, 29);
  return w;
}

/** A fix the player can act on, or one that comes by itself. */
function check(w: SimWorld, good: string, need: number, fix: Fix) {
  const store = w.stores.selected!;
  switch (fix.kind) {
    case 'standing':
      expect(w.builder.stations.length + w.builder.buildings.size).toBeGreaterThan(0);
      if (fix.why === 'input') expect(fix.good).toBeTruthy();
      break;
    case 'haul':
      expect(w.builder.stationById(fix.at.id)).toBeDefined();
      break;
    case 'build':
    case 'more': {
      const defs = fix.maker === 'station' ? STATION_DEFS : content.buildings;
      const def = defs.find((d) => d.id === fix.defId)!;
      expect(def.tier).toBeLessThanOrEqual(w.economy.tier);
      break;
    }
    case 'buy':
      expect(fix.units).toBeGreaterThanOrEqual(1);
      expect(fix.money).toBeLessThanOrEqual(w.economy.money);
      expect(fix.units).toBeLessThanOrEqual(store.cap(good) - store.get(good));
      break;
    case 'sell':
      expect(store.get(fix.good)).toBeGreaterThanOrEqual(fix.units);
      expect(fix.units).toBeGreaterThanOrEqual(1);
      break;
    case 'wait':
      if (need <= store.get(good)) expect(fix.days).toBe(0);
      else expect(fix.days === null || fix.days > 0).toBe(true);
  }
}

describe('supplyAdvice: never a dead end', () => {
  for (const mode of GAME_MODES)
    it(`${mode}: whatever the stock and the money, the fix can be acted on`, () => {
      const rng = new Rng(17);
      for (let n = 0; n < 150; n++) {
        const w = world(mode);
        const store = w.stores.selected!;
        w.economy.money = rng.pick([0, 1, 20, 300, 100000]);
        const held = rng.pick([0, 1, 10, 60, 2000]);
        for (const good of [...GOODS, 'wheat', 'water']) if (rng.chance(0.6)) store.add(good, held);
        let x = 10;
        for (const id of ['lumber', 'quarry', 'farm'])
          if (rng.chance(0.3)) station(w, id, (x += 9), 29);
        const good = rng.pick(GOODS);
        const need = rng.int(1, 400);
        const advice = supplyAdvice(good, need, w);
        check(w, good, need, advice.fix);
        // a corner with nothing to do is one with nothing to sell, no money and no maker
        const { fix } = advice;
        if (fix.kind === 'build' && fix.lacking && !fix.next) {
          const spare = [...store.held()].some(([id, v]) => id !== good && v >= 1);
          expect(spare, JSON.stringify(advice)).toBe(false);
          expect(w.economy.money).toBeLessThan(w.trade.spotQuote(good).buy * 2);
        }
      }
    });

  it('asks for the trade desk or a maker when nothing makes the good', () => {
    const w = world('normal');
    w.economy.money = 100000;
    const fix = supplyAdvice('iron', 50, w).fix;
    expect(fix.kind).toBe('buy');
    // the good is named, so a button deep in a chain of inputs buys the right one
    expect(fix.kind === 'buy' && fix.good).toBe('iron');
    w.stores.selected!.add('wood', 1000);
    w.stores.selected!.add('stone', 1000);
    w.stores.selected!.add('iron', 10);
    expect(supplyAdvice('iron', 500, w).fix.kind).toBe('build');
  });

  it('names the input a standing works lacks, with its own fix', () => {
    const w = world('easy');
    w.builder.free = true;
    w.builder.placeBuilding(20, 34, 'grinder');
    w.builder.free = false;
    expect(w.builder.buildings.size).toBe(1);
    w.economy.money = 100000;
    const advice = supplyAdvice('iron', 50, w);
    expect(advice.makers.map((m) => m.state)).toEqual(['input']);
    expect(advice.fix).toMatchObject({ kind: 'standing', why: 'input', good: 'stone' });
    expect(advice.fix.kind === 'standing' && advice.fix.next).toBeTruthy();
  });

  it('sends a train for goods that wait, where the mode needs hauling', () => {
    for (const mode of GAME_MODES) {
      const w = world(mode);
      // a standard engine and a wagon stand free: without them there is no train to send
      w.inventory.add('adler', 0);
      w.inventory.add('flatbed', 0);
      // trees behind the yard: one with none in reach makes nothing
      for (let x = 16; x <= 24; x++) w.map.terrain[27 * w.map.w + x] = Terrain.Forest;
      const lumber = station(w, 'lumber', 20, 29);
      for (let i = 0; i < 600; i++) lumber.tick(1);
      const { fix } = supplyAdvice('wood', 500, w);
      expect(fix.kind === 'haul', mode).toBe(mode !== 'easy');
    }
  });

  it('counts a young window as a whole day', () => {
    const w = world('normal');
    const store = w.stores.selected!;
    w.stores.tickUpkeep(1, new Map());
    store.add('wood', 30);
    expect(supplyAdvice('wood', 100, w).perDay).toBeCloseTo(30);
  });

  it('marks the makers of what a goal is short of', () => {
    const w = world('normal');
    station(w, 'lumber', 20, 29);
    w.crafting.recipes.add('flatbed');
    const plan = goalPlan({ ...emptyGoal(), wagons: ['flatbed'] }, w);
    expect(goalMakers(plan, w).map((m) => m.good)).toContain('wood');
  });
});

describe('supplyAdvice: no free ground on the land', () => {
  /** A game whose own land has no tree, with a wood in the first chunk for sale. */
  function treeless() {
    resetStationIds(1);
    const w = world('normal');
    const { regions } = w;
    const chunk = regions.unlocked.findIndex((u, i) => !u && regions.isRevealed(i));
    const r = regions.regionRect(chunk);
    for (let y = r.y + 4; y < r.y + 14; y++)
      for (let x = r.x + 4; x < r.x + 14; x++) w.map.terrain[y * w.map.w + x] = Terrain.Forest;
    w.economy.money = 1e6;
    // a lumber yard can be paid for, with the good itself still short
    w.stores.selected!.add('wood', 100);
    w.stores.selected!.add('stone', 100);
    return { w, chunk };
  }
  const advise = (w: SimWorld) => supplyAdvice('wood', 500, w).fix;

  it('names the chunk for sale that has it, its price, and a place on it', () => {
    const { w, chunk } = treeless();
    const fix = advise(w);
    expect(fix).toMatchObject({ kind: 'land', good: 'wood', chunk, money: w.regions.price(chunk) });
    if (fix.kind !== 'land') return;
    expect(w.regions.regionIndex(fix.at.x, fix.at.y)).toBe(chunk);
    expect(w.regions.unlocked[chunk]).toBe(false);
    expect(w.builder.harvestFactor(fix.at.x, fix.at.y, 'lumber')).toBeGreaterThan(0);
    // bought, the advice moves on to building the yard there
    w.regions.own(chunk);
    expect(advise(w)).toMatchObject({ kind: 'build', defId: 'lumber' });
  });

  it('keeps money to live on: not where the price would leave under 500', () => {
    const { w, chunk } = treeless();
    const price = w.regions.price(chunk);
    w.economy.money = price + 499;
    expect(advise(w).kind).not.toBe('land');
    w.economy.money = price + 500;
    expect(advise(w).kind).toBe('land');
  });

  it('is not said while the land has free ground, nor where none is for sale', () => {
    const { w } = treeless();
    for (let y = 24; y < 28; y++)
      for (let x = 16; x < 24; x++) w.map.terrain[y * w.map.w + x] = Terrain.Forest;
    expect(w.regions.isTileUnlocked(20, 26)).toBe(true);
    expect(advise(w)).toMatchObject({ kind: 'build', defId: 'lumber' });
    const bare = world('normal');
    bare.economy.money = 1e6;
    expect(advise(bare).kind).not.toBe('land');
  });
});

describe('supplyAdvice: coal with its works standing', () => {
  it('names the works that makes coal while its input is in stock, not the maker of the input', () => {
    const w = world('easy');
    w.builder.free = true;
    expect(w.builder.placeBuilding(44, 28, 'kiln')).not.toBeNull();
    w.builder.free = false;
    const store = w.stores.selected!;
    for (const good of ['wood', 'stone', 'water']) store.add(good, 200);
    w.economy.money = 0;
    // a trickle has arrived: too slow, so another maker is thought of
    store.add('coal', 1);
    const { fix } = supplyAdvice('coal', 100, w);
    expect(fix).toEqual({ kind: 'more', maker: 'works', defId: 'kiln' });
  });
});
