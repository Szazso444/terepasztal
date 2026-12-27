import { describe, expect, it } from 'vitest';
import { LIP, noStep, stepAt, stepGap, stepTone } from './steps';

const W = 80,
  H = 12;
/** Terraces that go down one level a row toward the camera, two rows to a tread. */
const tiles = new Uint8Array(W * H).map((_, k) => 6 - Math.floor(Math.floor(k / W) / 2));

/** The tones from tread to tread across the step between rows 5 and 6, at `x`. */
function across(x: number, ox: number) {
  const tones: number[] = [],
    p = noStep();
  for (let t = 0; t <= 1; t += 0.02) {
    const y = 5 + t,
      rise = Math.max(0, Math.min(1, (t - 0.16) / 0.68)),
      level = 4 - rise * rise * (3 - 2 * rise);
    stepAt(tiles, W, H, x, y, level, level * 9.8, x + ox, y, 0, p);
    tones.push(stepTone(p, 1, 0));
  }
  return tones;
}

describe('the light of a step on stony ground', () => {
  it('tells the level by its lip and its foot together, along the whole step and through the gaps', () => {
    let longest = 0,
      gaps = 0,
      dark = 0,
      all = 0;
    for (let ox = 0; ox < 800; ox += 70) {
      let run = 0;
      for (let x = 3; x < 73; x += 0.25) {
        const tones = across(x, ox),
          most = Math.max(...tones),
          least = Math.min(...tones);
        expect(most - least).toBeGreaterThan(LIP * 0.7);
        all++;
        if (stepGap(x + ox, 5.5) > 0.9) gaps++;
        run = stepGap(x + ox, 5.5) > 0.5 ? run + 0.25 : 0;
        longest = Math.max(longest, run);
        if (least < 0.9) dark++;
      }
    }
    // the dark foot is broken by slopes of grass, and still there for the most part
    expect(gaps).toBeGreaterThan(20);
    expect(longest).toBeLessThanOrEqual(3);
    expect(dark / all).toBeGreaterThan(0.6);
    expect(dark).toBeLessThan(all);
  });

  it('is quiet: nothing on it is more than about a third darker than its tread', () => {
    for (let x = 3; x < 73; x += 0.5) {
      const tones = across(x, 0);
      expect(Math.min(...tones) / tones[0]).toBeGreaterThan(0.65);
    }
  });

  it('leaves a level tread without face or lip', () => {
    const p = noStep();
    for (let x = 4; x < 70; x += 1.3) {
      stepAt(tiles, W, H, x, 5, 4, 39.2, x, 5, 0, p);
      expect(p.face + p.lip + p.bare).toBeLessThan(0.02);
    }
  });
});
