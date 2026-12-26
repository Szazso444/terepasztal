import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rules, DEFAULT_RULES, daySeconds } from '../sim/rules';
import { setSupplyMode, DEFAULT_SUPPLY } from '../sim/supply';
import { resetTrainIds } from '../sim/trains';
import { jamScene, type Siding } from '../testing/jamScene';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setSupplyMode(DEFAULT_SUPPLY);
  resetTrainIds();
});

const LOOP: Siding = { kind: 'loop', at: 4, length: 2 };
const DEAD_END: Siding = { kind: 'dead-end', at: 4, throat: 'farm', length: 3 };

describe('the depot warns exactly when a train is out with no passing place', () => {
  it('warns on a line with no siding, and with only a dead-end siding', () => {
    for (const siding of [undefined, DEAD_END]) {
      const s = jamScene({ siding });
      s.run(daySeconds() / 24);
      expect(s.w.fleet.jamsFrom(s.gate)).toBe(true);
    }
  });
  it('is quiet when the line holds a passing loop', () => {
    const s = jamScene({ siding: LOOP });
    s.run(daySeconds() / 24);
    expect(s.w.fleet.jamsFrom(s.gate)).toBe(false);
  });
  it('counts a train standing at the gate: it is on the line all the same', () => {
    const s = jamScene();
    expect(s.w.fleet.trains.length).toBeGreaterThan(0);
    expect(s.w.fleet.jamsFrom(s.gate)).toBe(true);
  });
  it('is quiet when no train is out', () => {
    const s = jamScene();
    for (const t of [...s.w.fleet.trains]) s.w.fleet.recall(t);
    expect(s.w.fleet.jamsFrom(s.gate)).toBe(false);
  });
});
