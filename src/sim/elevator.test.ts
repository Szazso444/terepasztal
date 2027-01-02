import { describe, it, expect } from 'vitest';
import { Elevator, ELEVATOR, ELEVATOR_DONE, type ElevatorEvent } from './elevator';
import { cargoDef } from './cargo';

const site = { x: 3, y: 4 };
function make(reactors = 2) {
  const grid = { reactors };
  let money = 0;
  const events: ElevatorEvent[] = [];
  const e = new Elevator({
    price: () => 10,
    reactors: () => grid.reactors,
    earn: (m) => (money += m),
  });
  e.onEvent = (x) => events.push(x);
  return { e, grid, events, money: () => money };
}
/** Keep the yard full and work for `seconds`, a second at a time. */
function supply(e: Elevator, seconds: number) {
  for (let t = 0; t < seconds; t++) {
    const needs = e.current()?.needs ?? {};
    for (const c of Object.keys(needs)) e.credit(c, 1e9);
    e.tick(1, site, t);
  }
}
const minutes = ELEVATOR.stages.reduce((a, s) => a + s.minutes, 0);

describe('space elevator', () => {
  it('names only cargo the game has, and lasts 1 to 1.5 hours at the least', () => {
    for (const s of ELEVATOR.stages)
      for (const c of Object.keys(s.needs)) expect(cargoDef(c)).toBeDefined();
    for (const c of ELEVATOR.service.cargo) expect(cargoDef(c)).toBeDefined();
    expect(minutes).toBeGreaterThanOrEqual(60);
    expect(minutes).toBeLessThanOrEqual(90);
  });

  it('takes no more than the yard holds, and nothing the stage has no use for', () => {
    const { e } = make();
    for (const [c, n] of Object.entries(e.current()!.needs)) {
      expect(e.credit(c, 1e9)).toBe(e.yardCap(c));
      expect(e.yardCap(c)).toBeLessThan(n);
      expect(e.credit(c, 1)).toBe(0);
    }
    expect(e.credit('luxury', 5)).toBe(0);
  });

  it('waits when trains stop, with nothing lost', () => {
    const { e } = make();
    e.credit('stone', 50);
    for (let t = 0; t < 1000; t++) e.tick(1, site, t);
    expect(e.worked('stone')).toBeCloseTo(50);
    expect(e.stage).toBe(0);
  });

  it('is built in the asked time when kept supplied, each stage once', () => {
    const { e, events } = make();
    supply(e, minutes * 60 - 5);
    expect(e.done).toBe(false);
    supply(e, 200);
    expect(e.stage).toBe(ELEVATOR_DONE);
    expect(events.filter((x) => x.kind === 'stage')).toHaveLength(ELEVATOR_DONE);
    expect(e.tripAt).toBeDefined();
    expect(e.height()).toBe(1);
  });

  it('does not build the drive without its reactors', () => {
    const { e, grid } = make(1);
    supply(e, minutes * 60);
    expect(e.current()!.id).toBe('drive');
    expect(e.reactorsShort(site)).toEqual({ have: 1, need: 2 });
    grid.reactors = 2;
    supply(e, minutes * 60);
    expect(e.done).toBe(true);
  });

  it('pays the service three times the price, a cabin at a time, across a save', () => {
    const { e, money } = make();
    supply(e, minutes * 60 + 200);
    expect(e.credit('luxury', 30)).toBe(30);
    expect(e.credit('stone', 30)).toBe(0);
    e.tick(10, site, 0);
    const b = make();
    b.e.load(JSON.parse(JSON.stringify(e.toJSON())));
    for (let t = 0; t < 60; t++) b.e.tick(1, site, t);
    expect(money() + b.money()).toBeCloseTo(30 * 10 * ELEVATOR.service.priceMul);
    expect(b.e.lifted).toBeCloseTo(30);
  });
});
