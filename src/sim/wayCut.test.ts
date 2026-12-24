import { describe, expect, it, vi } from 'vitest';
import { line, simWorld, station } from '../testing/simWorld';
import { lostStop } from './wayCut';
import type { Station } from './stations';
import type { Train } from './trains';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

/** A depot and two farms; which of them the rails still join is the test's to say. */
function places() {
  const w = simWorld({ terrain: 'grass', size: 64 });
  line(w, 10, 40, 50);
  const depot = station(w, 'depot', 8, 40);
  const near = station(w, 'farm', 20, 39);
  const far = station(w, 'farm', 30, 39);
  return { w, depot, near, far };
}

describe('lostStop', () => {
  const { w, depot, near, far } = places();
  const train = (over: Record<string, unknown>) =>
    ({
      state: 'loading',
      maintaining: false,
      dynamic: false,
      job: null,
      detour: null,
      atStation: near,
      depotId: depot.id,
      route: [near.id, far.id],
      routeIndex: 0,
      ...over,
    }) as unknown as Train;
  const all = () => true;
  const but = (gone: Station) => (s: Station) => s !== gone;

  it('names what a standing train can no longer get to, and nothing while it can', () => {
    for (const state of ['loading', 'waiting']) {
      expect(lostStop(train({ state }), w.builder.stations, all)).toBeNull();
      expect(lostStop(train({ state }), w.builder.stations, but(far))).toBe(far.id);
      expect(lostStop(train({ state, dynamic: true }), w.builder.stations, but(depot))).toBe(
        depot.id,
      );
      expect(lostStop(train({ state, dynamic: true }), w.builder.stations, but(far))).toBeNull();
    }
    // a moving train finds out by itself
    expect(lostStop(train({ state: 'moving' }), w.builder.stations, but(far))).toBeNull();
  });
});
