import { describe, it, expect } from 'vitest';
import { advanceSpin, DistanceGlide, spinPhase, SPIN_CAP } from './wheelSpin';

describe('wheel layers', () => {
  it('go through every phase in order as the train rolls forward, and close the cycle', () => {
    let u = 0;
    const seen: number[] = [];
    for (let i = 0; i < 80; i++) {
      u = advanceSpin(u, 0.01, 0.4);
      const p = spinPhase(u, 8);
      if (seen[seen.length - 1] !== p) seen.push(p);
    }
    expect(seen.slice(0, 9)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 0]);
    // 80 steps of 0.01 over a 0.4 tile cycle: exactly two cycles
    expect(Math.min(u, 1 - u)).toBeLessThan(1e-9);
  });
  it('run the other way when the train rolls back', () => {
    let u = 0.5;
    const seen: number[] = [];
    for (let i = 0; i < 20; i++) {
      u = advanceSpin(u, -0.01, 0.4);
      const p = spinPhase(u, 8);
      if (seen[seen.length - 1] !== p) seen.push(p);
    }
    expect(seen.slice(0, 5)).toEqual([3, 2, 1, 0, 7]);
  });
  it('hold a fast train to a third of a cycle a frame, still forwards', () => {
    expect(advanceSpin(0, 5, 0.05)).toBeCloseTo(SPIN_CAP, 12);
    expect(advanceSpin(0.9, 5, 0.05)).toBeCloseTo(0.9 + SPIN_CAP - 1, 12);
    expect(advanceSpin(0.1, -5, 0.05)).toBeCloseTo(0.1 - SPIN_CAP + 1, 12);
  });
  it('stand still with the train, and ignore a cycle of no length', () => {
    expect(advanceSpin(0.3, 0, 0.4)).toBe(0.3);
    expect(advanceSpin(0.3, 1, 0)).toBe(0.3);
    expect(advanceSpin(0.3, NaN, 0.4)).toBe(0.3);
  });
  it('name a frame for every place in the cycle', () => {
    expect(spinPhase(0, 4)).toBe(0);
    expect(spinPhase(0.999999, 4)).toBe(3);
    expect(spinPhase(1, 4)).toBe(3);
    expect(spinPhase(0.25, 4)).toBe(1);
  });
});

describe('DistanceGlide', () => {
  /** frames of a train whose distance steps once every `per` frames, as the sim's ticks do */
  function run(step: number, per: number, ticks: number) {
    const glide = new DistanceGlide();
    let distance = 50;
    glide.advance(1, distance, 1);
    const frames: number[] = [];
    for (let t = 0; t < ticks; t++) {
      distance += step;
      for (let k = 0; k < per; k++) frames.push(glide.advance(1, distance, k / per));
    }
    return frames;
  }
  it("spreads a tick's track over the frames it is shown for, so every frame rolls", () => {
    const frames = run(0.03, 3, 10);
    // after the first tick's lead-in every frame carries a third of a tick, none stands
    for (const f of frames.slice(3)) expect(f).toBeCloseTo(0.01, 12);
  });
  it('loses none of the track: the frames add up to the distance run', () => {
    const frames = run(0.045, 3, 20);
    const total = frames.reduce((a, b) => a + b, 0);
    // the last tick is still on its way: all but its unshown share has been rolled
    expect(total).toBeGreaterThan(0.045 * 19 - 1e-9);
    expect(total).toBeLessThanOrEqual(0.045 * 20 + 1e-9);
  });
  it('rolls nothing while paused and does not roll through a jump', () => {
    const glide = new DistanceGlide();
    glide.advance(1, 10, 1);
    expect(glide.advance(1, 10, 1)).toBe(0);
    expect(glide.advance(1, 500, 0)).toBe(0);
    expect(glide.advance(1, 500, 1)).toBe(0);
  });
  it('keeps trains apart and forgets a train that went', () => {
    const glide = new DistanceGlide();
    glide.advance(1, 0, 1);
    glide.advance(2, 100, 1);
    expect(glide.advance(2, 100.1, 1)).toBeCloseTo(0.1, 12);
    expect(glide.advance(1, 0.2, 1)).toBeCloseTo(0.2, 12);
    glide.drop(1);
    expect(glide.advance(1, 7, 1)).toBe(0);
  });
});
