// The faults of the card's advice an obedient player ran into (`src/testing/obedientPlayer.ts`):
// each was something it was told to do with nothing coming of it.

import { afterEach, describe, expect, it } from 'vitest';
import { line, simWorld, station } from '../testing/simWorld';
import { rules } from './rules';
import { supplyAdvice } from './supplyAdvice';
import { defaultStop } from './trains';
import { SIM_STEP } from './time';

const before = { ...rules };
afterEach(() => Object.assign(rules, before));

/** A standard depot at the east end of a line along row 30. */
function world() {
  const w = simWorld({ terrain: 'grass', size: 64, mode: 'normal', supply: 'full' });
  line(w, 8, 30, 50);
  const depot = station(w, 'depot', 51, 29);
  return { w, depot };
}

const spare = (w: ReturnType<typeof world>['w'], id: string) =>
  (w.inventory.items.find((i) => i.defId === id && i.assigned === null) ?? w.inventory.add(id, 0))
    .uid;

describe('a works out of every store', () => {
  it('is met with a warehouse to build', () => {
    const { w } = world();
    w.builder.free = true;
    w.builder.placeBuilding(20, 33, 'kiln');
    w.builder.free = false;
    const { fix } = supplyAdvice('coal', 100, w);
    expect(fix).toMatchObject({ kind: 'standing', why: 'noStore' });
    expect(fix.kind === 'standing' && fix.next).toMatchObject({
      kind: 'build',
      defId: 'warehouse',
    });
  });
});

describe('goods waiting in a warehouse', () => {
  function stocked() {
    const { w, depot } = world();
    const ware = station(w, 'warehouse', 20, 29);
    station(w, 'farm', 30, 29);
    w.stores.dockOf(ware)!.add('iron', 40);
    return { w, depot, ware };
  }

  it('asks for a train only while an engine stands free to fetch them', () => {
    const { w, ware } = stocked();
    w.inventory.add('adler', 0);
    w.inventory.add('wood_hopper', 0);
    w.inventory.add('flatbed', 0);
    const told = () => supplyAdvice('iron', 500, w).fix;
    expect(told()).toMatchObject({ kind: 'haul', at: { id: ware.id } });
    for (const i of w.inventory.items) if (i.kind === 'loco') i.assigned = 99;
    expect(told().kind).not.toBe('haul');
  });
});

describe('a train on the automatic route', () => {
  function send(custom: boolean) {
    const { w, depot } = world();
    const farm = station(w, 'farm', 30, 29);
    const stops = custom
      ? [{ ...defaultStop(farm.id), load: 'none' as const }, defaultStop(depot.id)]
      : [];
    const t = w.fleet.create(
      [spare(w, 'adler')],
      [spare(w, 'flatbed')],
      stops,
      undefined,
      'schedule',
      depot.id,
    );
    if (typeof t === 'string') throw new Error(t);
    const later = station(w, 'lumber', 20, 29);
    w.fleet.tick(SIM_STEP, SIM_STEP);
    return t.schedule.some((s) => s.stationId === later.id);
  }

  it('takes in a station built on its line later', () => {
    expect(send(false)).toBe(true);
  });
  it('is left alone when the player chose the stops', () => {
    expect(send(true)).toBe(false);
  });
});
