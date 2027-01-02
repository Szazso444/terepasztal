// A train works its segment and bogie poses out when they are first read. The oracle poses the
// trail at once, as it stands after each step: a late read, after the trail has moved on, turned
// round or been replaced, must give those numbers to the last bit.
import { describe, it, expect, vi } from 'vitest';
import { poseConsist, type VehiclePose } from './body';
import { Rng } from '../engine/rng';
import {
  buildTrafficScenario,
  SCENARIO_GDT,
  SCENARIO_MAX_TICKS,
  type TrafficScenario,
} from '../testing/trafficScenario';
import type { Train } from './trains';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

interface Trail {
  trail: { x: number; y: number }[];
}
const trailOf = (t: Train) => (t as unknown as Trail).trail;

function eager(t: Train) {
  const trail = trailOf(t);
  const lens = trail.map((p, i) =>
    i ? Math.hypot(p.x - trail[i - 1].x, p.y - trail[i - 1].y) : 0,
  );
  return poseConsist(trail, lens, t.vehicleSpecs, t.reversed);
}

/**
 * Run a scenario, reading each train's poses only now and then: what was posed at a step is held
 * with what the oracle said then, and compared some steps later.
 */
function run(s: TrafficScenario, rng: Rng) {
  const seen = { reads: 0, late: 0, previous: 0, turned: 0, reloaded: 0 };
  /** per train: what the oracle said when the poses now captured as previous were current */
  const captured = new Map<Train, VehiclePose[]>();
  const direction = new Map<Train, boolean>();
  for (let i = 0; i < SCENARIO_MAX_TICKS && !s.done(); i++) {
    s.step(SCENARIO_GDT, (i + 1) * SCENARIO_GDT);
    for (const t of s.fleet.trains) {
      // turning round inside a step captures poses there, which this test does not see
      if (direction.has(t) && direction.get(t) !== t.reversed) captured.delete(t);
      direction.set(t, t.reversed);
      // poses follow from the trail at once
      expect(t.poses).toStrictEqual(eager(t).poses);
      const roll = rng.next();
      if (roll < 0.03) {
        seen.reloaded++;
        const saved = JSON.parse(JSON.stringify(t.toJSON())) as { trail: number[][] };
        t.restoreTrail(saved.trail, t.reversed);
        captured.set(t, eager(t).vehiclePoses);
      } else if (roll < 0.05) {
        // turned round and, unread, turned back: both ways are posed from their own trail
        const turn = () => (t as unknown as { reverseConsist(): void }).reverseConsist();
        turn();
        seen.turned++;
        expect(t.vehiclePoses).toStrictEqual(eager(t).vehiclePoses);
        turn();
        captured.set(t, eager(t).vehiclePoses);
      } else if (roll < 0.13) {
        t.capturePoses();
        captured.set(t, eager(t).vehiclePoses);
      } else if (roll < 0.18) {
        seen.reads++;
        expect(t.vehiclePoses).toStrictEqual(eager(t).vehiclePoses);
        expect(t.vehiclePoses).toBe(t.vehiclePoses);
      } else if (roll < 0.23 && captured.has(t)) {
        seen.previous++;
        if (trailOf(t).length) seen.late++;
        expect(t.prevVehiclePoses).toStrictEqual(captured.get(t));
      }
    }
  }
  return seen;
}

describe('poses read late', () => {
  it('are the ones of the step they were posed at, through turns and reloads', () => {
    const total = { reads: 0, late: 0, previous: 0, turned: 0, reloaded: 0 };
    for (const [seed, count, pinned] of [
      [1, 3, false],
      [2, 5, false],
      [3, 4, true],
    ] as const) {
      const s = buildTrafficScenario(count, pinned);
      // the fleet captures no poses of its own: this test does, at its own moments
      s.fleet.beginFrame();
      const seen = run(s, new Rng(seed));
      for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += seen[k];
    }
    for (const [what, n] of Object.entries(total)) expect(n, what).toBeGreaterThan(0);
  }, 30_000);
});
