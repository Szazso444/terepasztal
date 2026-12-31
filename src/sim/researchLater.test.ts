// The cards of the Electric, Nuclear and Magnetic Ages: each changes its own rule and no other.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { content } from '../data/content';
import { wagonDef } from '../gacha/items';
import { Dir } from '../engine/iso';
import { Terrain } from '../world/tiles';
import { NEEDS, seasonUse } from './needs';
import { setResearchEffects, type ResearchId } from './researchEffects';
import { DEFAULT_RULES, rules, weekSeconds } from './rules';
import { setSupplyMode } from './supply';
import { MAX_DWELL_FULL, Train, consistPhysics, type TickCtx } from './trains';
import { upgradeSeconds } from './upgrade';
import { line, simWorld, station, type SimWorld } from '../testing/simWorld';

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setSupplyMode('simple');
});
afterEach(() => setResearchEffects());

const loco = (id: string) => ({
  uid: 1,
  level: 1,
  def: content.locomotives.find((d) => d.id === id)!,
});
const engine = (id: string) => new Train([loco(id)]);
/** What `read` gives before the card and with it. */
function both(card: ResearchId, read: () => number): [number, number] {
  setResearchEffects();
  const before = read();
  setResearchEffects([card]);
  const after = read();
  expect(before).toBeGreaterThan(0);
  return [before, after];
}
/** The speed factors along the way a train sets off on. */
const factors = (t: Train) =>
  (t as unknown as { pathPts: { factor: number }[] }).pathPts.map((p) => p.factor);
function sendTo(w: SimWorld, t: Train, stop: number) {
  t.route = [stop];
  w.fleet.trains.push(t);
  expect(t.dispatch(w.track, w.builder, w.map)).toBe(true);
}

describe('track cards of the later ages', () => {
  it('Timetables halves the wait for full wagons', () => {
    const [before, after] = both('timetables', () => engine('v63').fullWait);
    expect(before).toBe(MAX_DWELL_FULL);
    expect(after).toBe(MAX_DWELL_FULL / 2);
  });

  it('Rail Grinding halves what a train wears off the track', () => {
    const [before, after] = both('rail_grinding', () => {
      const w = simWorld({ terrain: 'grass', size: 32 });
      line(w, 2, 10, 20);
      const p = w.track.get(8, 10)!;
      const had = p.wear.health;
      w.builder.wear.hit(8, 10, Dir.W, 150);
      return had - p.wear.health;
    });
    expect(after).toBeCloseTo(before / 2);
  });

  it('Deep Cuttings lets a train keep its pace on hill ground', () => {
    const [before, after] = both('deep_cuttings', () => {
      const w = simWorld({ terrain: 'grass', size: 64 });
      line(w, 2, 30, 60);
      const stop = station(w, 'quarry', 50, 29);
      for (let x = 20; x < 30; x++) w.map.terrain[30 * w.map.w + x] = Terrain.Hill;
      const t = engine('v63');
      t.spawnAt(w.track, 10, 30, Dir.W);
      sendTo(w, t, stop.id);
      return Math.min(...factors(t));
    });
    expect(before).toBeLessThan(1);
    expect(after).toBe(1);
  });

  it('Banked Curves lets a train keep its pace in a curve', () => {
    const [before, after] = both('banked_curves', () => {
      const w = simWorld({ terrain: 'grass', size: 64 });
      const lay = (x: number, y: number, kind: 'straight' | 'curve', rot: number) => {
        w.builder.free = true;
        expect(w.builder.placeTrack(x, y, { kind, cls: 'narrow', cls2: 'narrow' }, rot)).toBe(true);
        w.builder.free = false;
      };
      for (let y = 4; y <= 20; y++) lay(10, y, 'straight', 0);
      lay(10, 21, 'curve', 0);
      lay(11, 21, 'curve', 2);
      for (let y = 22; y <= 44; y++) lay(11, y, 'straight', 0);
      const stop = station(w, 'quarry', 12, 38);
      const t = engine('mav490');
      t.spawnAt(w.track, 10, 14, Dir.N);
      sendTo(w, t, stop.id);
      return Math.min(...factors(t));
    });
    expect(before).toBeLessThan(1);
    expect(after).toBe(1);
  });
});

describe('engine cards of the later ages', () => {
  it('Regenerative Braking takes a third off the power, not off coal or oil', () => {
    const [before, after] = both('regenerative_braking', () => engine('v63').powerRate);
    expect(after).toBeCloseTo((before * 2) / 3);
    const [coal, still] = both('regenerative_braking', () => engine('mallard').coalRate);
    expect(still).toBe(coal);
  });

  it('High-Capacity Cells doubles what a battery wagon holds', () => {
    const [before, after] = both('high_capacity_cells', () => {
      const cart = {
        uid: 9,
        def: wagonDef('battery_cart'),
        level: 0,
        cargo: null,
        amount: 0,
        origin: null,
      };
      return ((t) => ((t.wagons = [cart]), t.batteryCap))(engine('v63'));
    });
    expect(after).toBe(before * 2);
  });

  it('Lean Rods halves the fuel rods an atomic engine takes', () => {
    const [before, after] = both('lean_rods', () => {
      let took = 0;
      const t = engine('atomic_loco') as unknown as {
        rodStore: () => { take(id: string, n: number): number };
        burnRods(gdt: number, ctx: TickCtx): void;
      };
      t.rodStore = () => ({ take: (_, n) => ((took += n), n) });
      t.burnRods(weekSeconds(), {} as TickCtx);
      return took;
    });
    expect(after).toBeCloseTo(before / 2);
  });

  it('Quick Start makes a train pick up speed half as fast again, and no faster at the top', () => {
    const of = () => consistPhysics([{ ...loco('v63'), mode: 'leading', engaged: true }], []);
    const [before, after] = both('quick_start', () => of().acceleration);
    expect(after).toBeCloseTo(before * 1.5);
    const [top, same] = both('quick_start', () => of().vMax);
    expect(same).toBe(top);
  });
});

describe('town cards of the later ages', () => {
  it('Prefabricated Parts halves the time of every upgrade', () => {
    for (const level of [2, 3, 4, 5, 6]) {
      const [before, after] = both('prefab_parts', () => upgradeSeconds(level));
      expect(after).toBeCloseTo(before / 2);
    }
  });

  it('Bulk Buying takes a fifth off what is bought, and buying to sell never pays', () => {
    const w = simWorld({ terrain: 'grass', size: 32 });
    const [spot, less] = both('bulk_buying', () => w.trade.spotQuote('iron').buy);
    expect(less).toBeCloseTo(spot * 0.8, 1);
    const [deal, lessDeal] = both('bulk_buying', () => w.trade.buyPrice('iron'));
    expect(lessDeal).toBeCloseTo(deal * 0.8);
    const [sell, same] = both('bulk_buying', () => w.trade.spotQuote('iron').sell);
    expect(same).toBe(sell);
    // with the market day on top, on its best day, still a loss
    setResearchEffects(['bulk_buying', 'market_day']);
    w.clock.time = 6.5 * (weekSeconds() / 7);
    expect(w.trade.spotQuote('iron').sell).toBeLessThan(w.trade.buyPrice('iron'));
  });

  it('Saver Lamps halves the power a home uses and leaves its other needs', () => {
    for (const n of NEEDS) {
      const [before, after] = both('saver_lamps', () => seasonUse(n, 'winter'));
      expect(after, n.id).toBeCloseTo(n.id === 'power' ? before / 2 : before);
    }
  });

  it('Welcome Office halves the days until the next resident', () => {
    const w = simWorld({ terrain: 'grass', size: 32 });
    const [before, after] = both('welcome_office', () => w.houses.growthDays);
    expect(after).toBe(before / 2);
  });
});
