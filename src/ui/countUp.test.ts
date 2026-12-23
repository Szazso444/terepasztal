import { describe, expect, it } from 'vitest';
import { COUNT_MAX_S, countStep, isJump } from './countUp';
import { forAll } from '../testing/property';

describe('the money counter', () => {
  it('arrives at any target that is not a jump within the longest time, never passing it', () => {
    forAll(
      (rng) => {
        const from = rng.range(-1000, 90000);
        // a change the counter counts: under a quarter of the money, or under 5,000
        const reach = Math.max(5000, 0.25 * Math.abs(from));
        return {
          from,
          to: from + rng.range(-1, 1) * reach,
          dt: [1 / 120, 1 / 60, 1 / 30, 0.1][rng.int(0, 3)],
        };
      },
      ({ from, to, dt }) => {
        expect(isJump(from, to)).toBe(false);
        let shown = from;
        let t = 0;
        let last = Math.abs(to - from);
        while (shown !== to && t < COUNT_MAX_S + 0.5) {
          shown = countStep(shown, to, dt);
          t += dt;
          const rest = Math.abs(to - shown);
          // closer every frame, and on the same side: it never overshoots
          expect(rest).toBeLessThanOrEqual(last);
          expect(Math.sign(to - shown) * Math.sign(to - from) >= 0).toBe(true);
          last = rest;
        }
        expect(shown).toBe(to);
        expect(t).toBeLessThanOrEqual(COUNT_MAX_S + 2 * dt + 1e-9);
      },
    );
  });

  it('stands still on a target it has reached, and on no time passing', () => {
    expect(countStep(500, 500, 0.016)).toBe(500);
    expect(countStep(500, 900, 0)).toBe(500);
  });

  it('counts a payout or a purchase but jumps on a load', () => {
    expect(isJump(40000, 41136)).toBe(false);
    expect(isJump(40000, 34000)).toBe(false);
    expect(isJump(1000, 6000)).toBe(false);
    expect(isJump(40000, 12000)).toBe(true);
    expect(isJump(0, 40000)).toBe(true);
  });
});
