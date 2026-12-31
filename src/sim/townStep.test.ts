import { afterEach, describe, expect, it } from 'vitest';
import { townStep } from './townStep';
import { HOUSE_ID } from './houses';
import { setGameMode } from './gameMode';
import { line, simWorld, station, type SimWorld } from '../testing/simWorld';

afterEach(() => setGameMode(undefined));

/** A Townhouse on track, and what `add` puts beside it. */
function town(mode: 'easy' | 'normal') {
  const w = simWorld({ terrain: 'grass', size: 48, mode });
  line(w, 10, 20, 24);
  station(w, 'town', 16, 19);
  return w;
}
function house(w: SimWorld, x: number, y: number) {
  w.builder.free = true;
  if (!w.builder.placeDecor(x, y, HOUSE_ID, 0)) throw new Error(`no house at ${x},${y}`);
  w.builder.free = false;
  w.houses.finishAll();
  return w.houses.at(x, y)!;
}

describe('the step a town asks for', () => {
  it('has none without a town', () => {
    expect(townStep(simWorld({ terrain: 'grass', size: 48, mode: 'normal' }))).toBeNull();
  });

  it('is a House, then a Warehouse, until the town is founded', () => {
    const w = town('normal');
    expect(townStep(w)).toMatchObject({ kind: 'house', founded: false });
    house(w, 14, 22);
    expect(townStep(w)).toMatchObject({ kind: 'warehouse', founded: false });
    station(w, 'warehouse', 20, 19);
    expect(w.towns.founded(w.towns.towns[0])).toBe(true);
    expect(townStep(w)?.founded).not.toBe(false);
  });

  it('asks for no Warehouse on Easy, which has none', () => {
    const w = town('easy');
    house(w, 14, 22);
    expect(townStep(w)?.kind).not.toBe('warehouse');
  });

  it('names what the people go without, and asks for a home only when all are met and full', () => {
    const w = town('normal');
    const h = house(w, 14, 22);
    station(w, 'warehouse', 20, 19);
    const deps = (lacks: string[]) => ({
      towns: w.towns,
      houses: {
        at: (x: number, y: number) => w.houses.at(x, y),
        capacity: () => 20,
        finished: () => true,
        needs: { lacks: () => lacks },
      },
    });
    h.residents = 20;
    expect(townStep(deps(['coal']))).toMatchObject({ kind: 'supply', goods: ['coal'] });
    expect(townStep(deps([]))).toMatchObject({ kind: 'house', founded: true });
    h.residents = 10;
    expect(townStep(deps([]))).toBeNull();
  });
});
