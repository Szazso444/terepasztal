import { describe, expect, it, vi } from 'vitest';
import type { Station } from '../sim/stations';
import type { Train } from '../sim/trains';
import { askDemolish, trainsNaming } from './demolishAsk';

const depot = { id: 1, name: 'Depot' } as unknown as Station;
const train = (over: Record<string, unknown>) =>
  ({
    name: 'Rocket 1',
    depotId: null,
    detour: null,
    atStation: null,
    schedule: [],
    program: [],
    ...over,
  }) as unknown as Train;

/** Every way a train can name a station. */
const NAMING = [
  { depotId: 1 },
  { detour: 1 },
  { atStation: { id: 1 } },
  { schedule: [{ stationId: 1 }] },
  { program: [{ stationId: 1 }] },
];

describe('demolishing a station', () => {
  it('goes at once only when no train names it', () => {
    const confirm = vi.fn(async () => true);
    const free = [train({ depotId: 2, schedule: [{ stationId: 3 }] })];
    expect(askDemolish(depot, free, confirm, vi.fn())).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    for (const over of NAMING) expect(trainsNaming(depot, [train(over)])).toHaveLength(1);
  });

  it('asks with the trains named, and removes on a yes only', async () => {
    for (const answer of [true, false]) {
      const remove = vi.fn();
      const confirm = vi.fn(async (_title: string, _text: string) => answer);
      const trains = [train({ depotId: 1 }), train({ name: 'Puffer 2', detour: 1 })];
      expect(askDemolish(depot, trains, confirm, remove)).toBe(true);
      expect(remove).not.toHaveBeenCalled();
      await Promise.resolve();
      expect(confirm.mock.calls[0][1]).toContain('Rocket 1 · Puffer 2');
      expect(remove).toHaveBeenCalledTimes(answer ? 1 : 0);
    }
  });
});
