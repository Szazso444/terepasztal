import { describe, expect, it, vi } from 'vitest';
import {
  ARRIVE_SPACING_S,
  HornGate,
  nextPayoutRef,
  PAYOUT_REF_FLOOR,
  payoutSize,
  ramp,
} from './soundMath';

describe('how big a payout sounds', () => {
  const amounts = [1, 20, 50, 100, 200, 499, 500, 1000, 1616, 5000, 8000, 30000, 100000];

  it('never falls as the amount grows, and stays in 0..1', () => {
    for (const ref of [PAYOUT_REF_FLOOR, 120, 1000, 20000]) {
      let prev = -1;
      for (const a of amounts) {
        const s = payoutSize(a, ref);
        expect(s).toBeGreaterThanOrEqual(prev);
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThanOrEqual(1);
        prev = s;
      }
    }
  });

  it('tells $20 from $499 and $499 from $5,000 with no plateau between', () => {
    const at = (a: number) => payoutSize(a);
    expect(at(499) - at(20)).toBeGreaterThan(0.2);
    expect(at(5000) - at(499)).toBeGreaterThan(0.1);
    expect(at(30000) - at(5000)).toBeGreaterThan(0.1);
    expect(at(100000) - at(30000)).toBeGreaterThan(0.05);
    // a step of a third in the amount is a step in the sound anywhere on the scale
    for (const a of [30, 80, 300, 900, 3000]) expect(at(a * 1.33)).toBeGreaterThan(at(a));
  });

  it('is smaller when the player earns more, and a contract is never below 0.8', () => {
    expect(payoutSize(500, 4000)).toBeLessThan(payoutSize(500, 100));
    expect(payoutSize(20, 100, true)).toBeGreaterThanOrEqual(0.8);
    expect(payoutSize(1616, 100, true)).toBeGreaterThan(payoutSize(499, 100));
  });

  it('keeps a running mean of what the player earns, never below the floor', () => {
    expect(nextPayoutRef(null, 5)).toBe(PAYOUT_REF_FLOOR);
    let ref: number | null = null;
    for (let i = 0; i < 40; i++) ref = nextPayoutRef(ref, 400);
    expect(ref).toBeGreaterThan(390);
    expect(ref).toBeLessThanOrEqual(400.0001);
  });

  it('ramps smoothly and stays inside 0..1', () => {
    expect(ramp(0, 0.2, 0.6)).toBe(0);
    expect(ramp(1, 0.2, 0.6)).toBe(1);
    expect(ramp(0.4, 0.2, 0.6)).toBeCloseTo(0.5, 6);
  });
});

describe('a trip is not said three times', () => {
  it('lets a train arrive once in a while, and holds the departure toot after it', () => {
    const g = new HornGate();
    expect(g.arrival(1, 0)).toBe(true);
    expect(g.arrival(1, 1000)).toBe(false);
    expect(g.allow(1, 'depart', 1500, { focused: true, audible: true })).toBe(false);
    expect(g.allow(2, 'depart', 1500, { focused: true, audible: true })).toBe(true);
    expect(g.arrival(1, ARRIVE_SPACING_S * 1000 + 10)).toBe(true);
    expect(
      g.allow(1, 'depart', ARRIVE_SPACING_S * 1000 + 20_000, { focused: true, audible: true }),
    ).toBe(true);
  });
});

describe('the music duck runs whatever the clock resolution', () => {
  it('reaches its depth in the hold and is back at 1 after the release, with a clock frozen at its first read', async () => {
    const { audio } = await import('./audio');
    const bus = audio as unknown as { duckLevel: number };
    let now = 1000;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const spy = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const advance = (ms: number) => {
      for (let i = 0; i < ms; i += 10) {
        now += 10;
        vi.advanceTimersByTime(10);
      }
    };
    try {
      audio.duck(0.5, 200, 300);
      expect(bus.duckLevel).toBe(1); // t = 0: nothing has moved yet, and it must not end here
      advance(150);
      expect(bus.duckLevel).toBeCloseTo(0.5, 5);
      advance(200);
      expect(bus.duckLevel).toBeGreaterThan(0.5);
      expect(bus.duckLevel).toBeLessThan(1);
      advance(300);
      expect(bus.duckLevel).toBe(1);
    } finally {
      spy.mockRestore();
      vi.useRealTimers();
    }
  });
});
