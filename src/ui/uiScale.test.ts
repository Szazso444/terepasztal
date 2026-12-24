import { describe, expect, it } from 'vitest';
import { scaleFor } from './uiScale';

describe('scaleFor', () => {
  it('keeps the size of 1 on every window up to the one the panels are laid out for', () => {
    for (const [w, h] of [
      [960, 540],
      [1366, 768],
      [1600, 900],
      [3440, 900],
    ])
      expect(scaleFor(w, h)).toBe(1);
  });

  it('never leaves the panels less room than the layout asks for', () => {
    for (let w = 1640; w <= 5120; w += 40)
      for (let h = 900; h <= 2880; h += 60) {
        const s = scaleFor(w, h);
        expect(w / s).toBeGreaterThanOrEqual(1640 - 1e-6);
        expect(h / s).toBeGreaterThanOrEqual(900 - 1e-6);
      }
  });

  it('grows with the window and in steps of 0.05', () => {
    let last = 1;
    for (let k = 1; k <= 3; k += 0.01) {
      const s = scaleFor(1640 * k, 900 * k);
      expect(s).toBeGreaterThanOrEqual(last);
      expect(Math.abs(s * 20 - Math.round(s * 20))).toBeLessThan(1e-9);
      last = s;
    }
    expect(last).toBeGreaterThan(1.5);
  });
});
