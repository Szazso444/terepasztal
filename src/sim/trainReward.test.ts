import { afterEach, describe, it, expect } from 'vitest';
import { line, simWorld, station } from '../testing/simWorld';
import { rules } from './rules';
import { TrainRewards, type TrainReward } from './trainReward';

const before = { ...rules };
afterEach(() => Object.assign(rules, before));

function world() {
  const w = simWorld({ terrain: 'grass', size: 64, mode: 'normal' });
  line(w, 8, 30, 50);
  station(w, 'lumber', 14, 29);
  const depot = station(w, 'depot', 51, 29);
  w.stores.selected!.add('coal', 2000);
  w.stores.selected!.add('water', 2000);
  const loco = w.inventory.add('mav375', 0);
  const wagon = w.inventory.add('flatbed', 0);
  return { w, depot, uids: [[loco.uid], [wagon.uid]] as const };
}

describe('TrainRewards', () => {
  it('tells once what the first run brought, and nothing before it brought anything', () => {
    const { w, depot, uids } = world();
    const rewards = new TrainRewards(w.fleet);
    const train = w.fleet.create([...uids[0]], [...uids[1]], [], undefined, 'schedule', depot.id);
    if (typeof train === 'string') throw new Error(train);
    rewards.watch(train, 0);
    let stored = 0;
    w.fleet.onStored = (e) => (stored += e.amount);
    const told: TrainReward[] = [];
    let now = 0;
    for (let i = 0; i < 20000 && !told.length; i++) {
      now += 0.1;
      for (const s of w.builder.stations) s.tick(0.1);
      w.fleet.tick(0.1, now);
      const due = rewards.update(now);
      if (!due.length) expect(train.state === 'loading' || stored < 1).toBe(true);
      told.push(...due);
    }
    expect(told).toHaveLength(1);
    expect(told[0].trainId).toBe(train.id);
    expect(told[0].units.wood).toBeCloseTo(stored);
    expect(told[0].perDayAfter).toBeGreaterThan(told[0].perDayBefore);
    rewards.watch(train, now);
    for (let i = 0; i < 2000; i++) {
      now += 0.1;
      w.fleet.tick(0.1, now);
      expect(rewards.update(now)).toEqual([]);
    }
  });

  it('waits for half a load or a full round: a first few units are nothing to tell', () => {
    const { w, depot, uids } = world();
    const rewards = new TrainRewards(w.fleet);
    const train = w.fleet.create([...uids[0]], [...uids[1]], [], undefined, 'schedule', depot.id);
    if (typeof train === 'string') throw new Error(train);
    rewards.watch(train, 0);
    const room = train.wagons[0].def.capacity;
    train.state = 'moving';
    train.trip.delivered.wheat = room / 2 - 1;
    expect(rewards.update(10)).toEqual([]);
    train.trip.delivered.wheat = room / 2;
    expect(rewards.update(20)).toHaveLength(1);
  });

  it('tells a small load too once the train has been its whole round', () => {
    const { w, depot, uids } = world();
    const rewards = new TrainRewards(w.fleet);
    const train = w.fleet.create([...uids[0]], [...uids[1]], [], undefined, 'schedule', depot.id);
    if (typeof train === 'string') throw new Error(train);
    rewards.watch(train, 0);
    train.state = 'moving';
    train.lastTrip = { ...train.trip, delivered: { wheat: 1 } };
    expect(rewards.update(10)).toHaveLength(1);
  });

  it('drops a train that left service', () => {
    const { w, depot, uids } = world();
    const rewards = new TrainRewards(w.fleet);
    const train = w.fleet.create([...uids[0]], [...uids[1]], [], undefined, 'schedule', depot.id);
    if (typeof train === 'string') throw new Error(train);
    rewards.watch(train, 0);
    w.fleet.recall(train);
    expect(rewards.update(1)).toEqual([]);
  });
});
