import { describe, expect, it } from 'vitest';
import { emptyMap } from '../../world/mapgen';
import { buildRelief, reliefHeight } from '../terrainRelief';
import { bankAt, bankShade, earthAt, lightBank, lightSnow, noBank, type Bank } from './bank';

/** Level ground with a plateau one level up in the middle of it. */
function plateau() {
  const map = emptyMap(3, 24, 24);
  map.generatedLevel = new Uint8Array(24 * 24);
  for (let y = 8; y < 16; y++) for (let x = 8; x < 16; x++) map.generatedLevel[y * 24 + x] = 1;
  return { map, relief: buildRelief(map, new Set()) };
}
const { map, relief } = plateau();
const at = (x: number, y: number) => {
  const out: Bank = noBank();
  bankAt(map, relief, (p, q) => reliefHeight(map, relief, p, q), x, y, 0, out);
  return out;
};
/** The mean of a reading along a stretch of one side, as its edge wanders. */
const along = (of: (t: number) => number) => {
  let sum = 0;
  for (let n = 0; n < 40; n++) sum += of(9.5 + (n / 40) * 5) / 40;
  return sum;
};

describe('the light of a one-level bank', () => {
  it('leaves level ground alone, high and low', () => {
    for (const [x, y] of [
      [12, 12],
      [3, 3],
      [20, 5],
    ])
      expect(at(x, y)).toMatchObject({ on: 0, crest: 0, foot: 0 });
  });

  it('knows the two sides to the light from the two away from it, all along', () => {
    // the surface climbs along x on the west side, along y on the north side
    expect(along((t) => at(7.5, t).face)).toBeGreaterThan(0.8);
    expect(along((t) => at(t, 15.5).face)).toBeGreaterThan(0.8);
    expect(along((t) => at(15.5, t).face)).toBeLessThan(-0.8);
    expect(along((t) => at(t, 7.5).face)).toBeLessThan(-0.8);
    for (const side of [7.5, 15.5]) expect(along((t) => at(side, t).on)).toBeGreaterThan(0.9);
  });

  it('has its crest on the upper ground and its foot on the lower', () => {
    expect(along((t) => at(15.32, t).crest)).toBeGreaterThan(
      along((t) => at(15.68, t).crest) + 0.2,
    );
    expect(along((t) => at(15.68, t).foot)).toBeGreaterThan(along((t) => at(15.32, t).foot) + 0.2);
  });

  it('parts the bank from the ground beside it, and never makes soot of it', () => {
    const lit = (bank: Bank, sand: number) => {
      const c = [140, 150, 60];
      lightBank(c, bank, 1, sand);
      return (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / 137.1;
    };
    for (const sand of [0, 1]) {
      const turned = lit({ ...noBank(), on: 1, face: -1, crest: 0, foot: 0 }, sand),
        crest = lit({ ...noBank(), on: 0, face: 0, crest: 1, foot: 0 }, sand);
      expect(turned).toBeLessThan(0.88);
      expect(turned).toBeGreaterThan(0.66);
      expect(crest).toBeGreaterThan(1.08);
    }
  });

  it('stands out all along, on a dark meadow and on a light one', () => {
    const luma = (c: number[]) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2],
      // the mean over a run of the brightest and of the darkest point across the step
      across = (meadow: number[], point: (t: number, d: number) => [number, number]) => {
        let rim = 0,
          foot = 0;
        for (let n = 0; n < 40; n++) {
          let high = 0,
            low = 255;
          for (let d = -0.7; d <= 0.7; d += 0.05) {
            const c = [...meadow];
            lightBank(c, at(...point(9.5 + n / 8, d)), 1, 0);
            high = Math.max(high, luma(c));
            low = Math.min(low, luma(c));
          }
          rim += high / 40;
          foot += low / 40;
        }
        return [rim / luma(meadow), foot / luma(meadow)];
      };
    for (const meadow of [
      [72, 92, 34],
      [104, 122, 44],
      [176, 172, 70],
    ])
      for (const point of [
        (t: number, d: number): [number, number] => [15.5 + d, t],
        (t: number, d: number): [number, number] => [t, 15.5 + d],
        (t: number, d: number): [number, number] => [7.5 + d, t],
        (t: number, d: number): [number, number] => [t, 7.5 + d],
      ]) {
        const [rim, foot] = across(meadow, point);
        expect(rim).toBeGreaterThan(1.12);
        expect(foot).toBeLessThan(0.82);
        expect(rim / foot).toBeGreaterThan(1.45);
        // and no black line
        expect(foot).toBeGreaterThan(0.45);
      }
  });

  it('keeps the colour of the ground on its lit side', () => {
    const luma = (c: number[]) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2],
      full = (c: number[]) => 1 - Math.min(...c) / Math.max(...c);
    for (const ground of [
      [72, 92, 34],
      [104, 122, 44],
      [150, 168, 38],
      [176, 172, 70],
      [80, 97, 75],
    ])
      for (const crest of [0.3, 0.7, 1.15])
        for (const on of [0, 0.5, 1]) {
          const c = [...ground];
          lightBank(c, { ...noBank(), on, crest, face: 1 }, 1, 0);
          // no more coloured than it was, and only a little lighter and warmer
          expect(full(c)).toBeLessThan(full(ground) + 0.01);
          expect(luma(c) / luma(ground)).toBeLessThan(1.33);
          expect(c[0] / c[1] / (ground[0] / ground[1])).toBeLessThan(1.09);
        }
  });

  it('has no even line of light along its crest', () => {
    const run = Array.from({ length: 200 }, (_, n) => {
      let most = 0;
      for (let d = -0.35; d <= 0.1; d += 0.05)
        most = Math.max(most, at(15.5 + d, 9 + n * 0.03).crest);
      return most;
    });
    const mean = run.reduce((a, b) => a + b, 0) / run.length,
      spread = Math.sqrt(run.reduce((a, b) => a + (b - mean) ** 2, 0) / run.length);
    expect(spread / mean).toBeGreaterThan(0.25);
  });

  it('shows under snow too, blue and not grey', () => {
    const c = [214, 220, 228];
    lightSnow(c, { ...noBank(), on: 1, face: -1, crest: 0, foot: 0 }, 1);
    expect(c[0]).toBeLessThan(214 * 0.85);
    expect(c[2]).toBeGreaterThan(c[0] + 25);
  });

  it("leaves at least three fifths of the ground's light, however many shades meet", () => {
    let before = 0;
    for (let share = 0; share <= 1; share += 0.01) {
      const left = bankShade(share);
      expect(left).toBeGreaterThan(0.6);
      expect(left).toBeLessThanOrEqual(1);
      // and a darker shade stays darker
      expect(left).toBeGreaterThanOrEqual(before);
      before = left;
    }
  });

  it('shows earth as one face and never as bars', () => {
    const face = (up: number, tall = 1, near = 0.7): Bank => ({
      ...noBank(),
      ...{ on: 1, near, up, tall },
    });
    let seen = 0,
      narrow = 0,
      runs = 0;
    for (let y = 0; y < 60; y++)
      for (let x = 0, run = 0; x < 2400; x++) {
        const open = earthAt(face(0.44), 1, x, y * 60) > 0.5;
        if (open) {
          seen++;
          run++;
        } else if (run) {
          runs++;
          if (run < 5) narrow++;
          run = 0;
        }
      }
    expect(runs).toBeGreaterThan(20);
    expect(narrow / runs).toBeLessThan(0.1);
    // now and then only
    expect(seen / 144000).toBeLessThan(0.3);
    // turf over its top and at its foot; none on a low bank, or one that is not seen
    for (let x = 0; x < 2400; x++) {
      for (const up of [0.02, 0.92]) expect(earthAt(face(up), 1, x, 0)).toBe(0);
      expect(earthAt(face(0.44, 0.5), 1, x, 0)).toBe(0);
      expect(earthAt(face(0.44, 1, -0.7), 1, x, 0)).toBe(0);
    }
  });

  it('gives a bank in snow a white edge above and a blue face', () => {
    const lip = [214, 220, 228],
      side = [214, 220, 228];
    lightSnow(lip, { ...noBank(), crest: 1 }, 1);
    lightSnow(side, { ...noBank(), on: 1, face: 1 }, 1);
    expect(lip[0]).toBeGreaterThan(229);
    expect(side[0]).toBeLessThan(195);
    expect(side[2]).toBeGreaterThan(side[0] + 20);
  });
});
