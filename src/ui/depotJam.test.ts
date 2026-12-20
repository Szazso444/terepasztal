import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rules, DEFAULT_RULES, daySeconds } from '../sim/rules';
import { setSupplyMode, DEFAULT_SUPPLY } from '../sim/supply';
import { resetTrainIds } from '../sim/trains';
import { jamScene, type Siding } from '../testing/jamScene';
import { noPassingAhead } from './depotView';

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
      expect(noPassingAhead(s.w.track, s.gate, s.depot.gateTiles(), s.w.fleet.trains)).toBe(true);
    }
  });
  it('is quiet when the line holds a passing loop', () => {
    const s = jamScene({ siding: LOOP });
    s.run(daySeconds() / 24);
    expect(noPassingAhead(s.w.track, s.gate, s.depot.gateTiles(), s.w.fleet.trains)).toBe(false);
  });
  it('is quiet when no train is out: a train standing at the depot gate is in the depot', () => {
    const s = jamScene();
    const parked = s.w.fleet.trains.map((t) => ({ headTile: s.gate, state: t.state }));
    expect(noPassingAhead(s.w.track, s.gate, s.depot.gateTiles(), parked)).toBe(false);
    expect(noPassingAhead(s.w.track, s.gate, s.depot.gateTiles(), [])).toBe(false);
  });
  it('is quiet when no gate is known', () => {
    const s = jamScene();
    expect(noPassingAhead(s.w.track, null, s.depot.gateTiles(), s.w.fleet.trains)).toBe(false);
  });
});
