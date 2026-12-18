import { describe, expect, it } from 'vitest';
import { EDGE_DWELL_S, EDGE_RAMP_S, EdgeScroll } from './edgeScroll';

const run = (s: EdgeScroll, seconds: number, atEdge: boolean, dt = 1 / 60) => {
  let last = 0;
  for (let t = 0; t < seconds; t += dt) last = s.step(dt, atEdge);
  return last;
};

describe('edge scrolling', () => {
  it('does nothing for a pointer that only passes the edge', () => {
    const s = new EdgeScroll();
    expect(run(s, EDGE_DWELL_S * 0.8, true)).toBe(0);
    expect(s.step(1 / 60, false)).toBe(0);
    // leaving resets the wait: coming back starts it again
    expect(run(s, EDGE_DWELL_S * 0.8, true)).toBe(0);
  });

  it('starts slowly after the dwell and ramps to full, never above it', () => {
    const s = new EdgeScroll();
    run(s, EDGE_DWELL_S + 0.05, true);
    const first = s.step(1 / 60, true);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.5);
    const full = run(s, EDGE_RAMP_S + 1, true);
    expect(full).toBe(1);
    expect(run(s, 5, true)).toBe(1);
  });

  it('a stalled frame does not skip the dwell', () => {
    const s = new EdgeScroll();
    expect(s.step(5, true)).toBe(0);
  });

  it('a held stroke (not at the edge for the camera) keeps it at zero', () => {
    const s = new EdgeScroll();
    run(s, 2, true);
    expect(run(s, 2, false)).toBe(0);
  });
});
