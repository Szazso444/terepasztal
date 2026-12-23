import { describe, it, expect } from 'vitest';
import { simWorld, station, type SimWorld } from '../testing/simWorld';
import { BASIC_WAGONS, craftResources, lineOpen } from '../gacha/crafting';
import { TrainLoop, sameConsist } from './trainLoop';
import type { TrainGoal } from './trainGoal';

function narrow(w: SimWorld, x0: number, x1: number, y: number) {
  for (let x = x0; x <= x1; x++)
    w.builder.placeTrack(x, y, { kind: 'straight', cls: 'narrow', cls2: 'narrow' }, 1);
}

/** A narrow depot, a farm down the line, the start kit's recipes and plenty of material. */
function world(linked = true) {
  const w = simWorld({ terrain: 'grass', size: 48, mode: 'normal' });
  w.builder.free = true;
  const depot = station(w, 'narrow_depot', 20, 20);
  const gate = Math.max(...depot.gateTiles().map((g) => g.x));
  if (linked) {
    narrow(w, gate, gate + 10, 20);
    station(w, 'farm', gate + 9, 19);
  } else narrow(w, gate, gate + 1, 20);
  w.builder.free = false;
  for (const id of ['mav490', 'narrow_box']) w.crafting.recipes.add(id);
  const store = w.stores.selected!;
  for (const id of [...craftResources(), 'water', 'food']) store.add(id, 1000);
  const loop = new TrainLoop(w, () => w.clock.time);
  const goal: TrainGoal = {
    locos: ['mav490'],
    wagons: Array<string>(5).fill('narrow_box'),
    depotId: depot.id,
  };
  return { w, loop, goal, store };
}

describe('TrainLoop', () => {
  it('builds what is missing, sends the train out and clears the goal it reached', () => {
    const { w, loop, goal } = world();
    const heard: string[] = [];
    loop.listen({
      goal: (g) => heard.push(g ? 'goal' : 'clear'),
      built: (m) => heard.push(`built ${m.length}`),
      sent: () => heard.push('sent'),
    });
    loop.setGoal(goal);
    const missing = loop.plan(goal).toBuild.length;
    expect(missing).toBe(2);
    const res = loop.buildAndSend(goal);
    expect(res.kind).toBe('sent');
    expect(w.fleet.trains).toHaveLength(1);
    expect(w.fleet.trains[0].wagons).toHaveLength(5);
    expect(loop.goal).toBeNull();
    expect(heard).toEqual(['goal', `built ${missing}`, 'clear', 'sent']);
  });

  it('spends nothing when the train could not roll out', () => {
    const { w, loop, goal, store } = world(false);
    const before = craftResources().map((id) => store.get(id));
    const res = loop.buildAndSend(goal);
    expect(['refused', 'notReady']).toContain(res.kind);
    expect(craftResources().map((id) => store.get(id))).toEqual(before);
    expect(w.fleet.trains).toHaveLength(0);
  });

  it('refuses a train its engine cannot haul before anything is built', () => {
    const { loop, goal, store } = world();
    const heavy = { ...goal, wagons: Array<string>(16).fill('maint_wagon_narrow') };
    expect(loop.plan(heavy).blockers.map((b) => b.kind)).toContain('heavy');
    const iron = store.get('iron');
    expect(loop.buildAndSend(heavy).kind).toBe('notReady');
    expect(store.get('iron')).toBe(iron);
  });

  it('learns the four basic wagons with the first standard depot, once', () => {
    const { w, loop } = world();
    const heard: string[][] = [];
    loop.listen({ learned: (m) => heard.push(m) });
    loop.tick();
    expect(heard).toEqual([]);
    station(w, 'depot', 8, 34);
    loop.tick();
    loop.tick();
    expect(heard).toEqual([[...BASIC_WAGONS]]);
    expect(BASIC_WAGONS.every((id) => w.crafting.knows(id))).toBe(true);
    // each runs on the line a new depot starts with, in the first age
    expect(BASIC_WAGONS.every((id) => lineOpen(id, 0))).toBe(true);
  });

  it('an empty goal is no goal, and a listener that left hears nothing', () => {
    const { loop, goal } = world();
    let n = 0;
    const off = loop.listen({ goal: () => n++ });
    loop.setGoal({ locos: [], wagons: [], depotId: null });
    expect(loop.goal).toBeNull();
    off();
    loop.setGoal(goal);
    expect(n).toBe(1);
  });

  it('tells apart consists by their vehicles, not their order', () => {
    const g = (wagons: string[]): TrainGoal => ({ locos: ['mav490'], wagons, depotId: null });
    expect(sameConsist(g(['a', 'b']), g(['b', 'a']))).toBe(true);
    expect(sameConsist(g(['a']), g(['a', 'a']))).toBe(false);
  });
});
