import { describe, expect, it } from 'vitest';
import { browAt, HillForm, waveAt } from './treads';

describe('the lines of a slope where level follows level', () => {
  /** A plane that climbs two levels a tile along x and one along y, cut into whole levels: all zigzag. */
  const size = 40,
    levels = new Uint8Array(size * size).map((_, k) => 118 - 2 * (k % size) - Math.floor(k / size)),
    form = new HillForm();
  form.begin(levels, size, size, 12, 12, 16, 16);

  it('is told a step by itself from a slope of many', () => {
    form.read(20, 20);
    expect(form.close).toBe(1);
    const one = new Uint8Array(size * size).map((_, k) => (k % size < 20 ? 3 : 2)),
      by = new HillForm();
    by.begin(one, size, size, 12, 12, 16, 16);
    for (let x = 14; x < 26; x += 0.2) {
      by.read(x, 20);
      expect(by.close).toBeLessThan(0.05);
    }
  });

  it('draws each level as one long line that runs straight on, whatever the tiles do', () => {
    const line = (x: number, y: number) => {
      form.read(x, y);
      return form.h + waveAt(form, x, y);
    };
    for (const at of [58.5, 61.5, 64.5]) {
      let last = NaN;
      for (let y = 14; y < 26; y += 0.25) {
        // along one level of the plane, which falls two along x and one along y: where the line crosses
        let x = (118 - at - y) / 2 - 0.6;
        while (line(x, y) > at && x < 40) x += 0.01;
        const off = x - (118 - at - y) / 2;
        expect(Math.abs(off)).toBeLessThan(0.5);
        // no step in it from tile to tile
        if (!Number.isNaN(last)) expect(Math.abs(off - last)).toBeLessThan(0.12);
        last = off;
      }
    }
  });

  it('are strong every third or fourth, and nowhere all alike', () => {
    let strong = 0,
      all = 0;
    for (let x = 0; x < 300; x += 3) {
      const list = Array.from({ length: 16 }, (_, level) => browAt(level, x, 0.4 * x));
      expect(Math.max(...list) - Math.min(...list)).toBeGreaterThan(0.3);
      for (const v of list) {
        all++;
        if (v > 0.5) strong++;
      }
    }
    expect(strong / all).toBeGreaterThan(0.1);
    expect(strong / all).toBeLessThan(0.45);
  });
});
