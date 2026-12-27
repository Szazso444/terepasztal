import { describe, expect, it } from 'vitest';
import { stepLight, withinStep } from './treads';

const W = 60,
  H = 12;
/** Terraces that go down one level a row toward the camera, two rows to a tread. */
const tiles = new Uint8Array(W * H).map((_, k) => 6 - Math.floor(Math.floor(k / W) / 2));
/** The light from the foot to the edge of the step to level `top` at `wx`. */
const across = (top: number, wx: number, wy: number) =>
  Array.from({ length: 50 }, (_, n) => stepLight((n + 1) / 51, top, wx, wy));
const contrast = (list: number[]) => Math.max(...list) - Math.min(...list);

describe('the light of a step on stony ground', () => {
  it('tells every level along its whole length, and is stronger here than there', () => {
    const all: number[] = [];
    for (let wx = 0; wx < 400; wx += 0.7) all.push(contrast(across(4, wx, 5)));
    expect(Math.min(...all)).toBeGreaterThan(0.2);
    expect(Math.max(...all)).toBeLessThan(0.65);
    expect(Math.max(...all) - Math.min(...all)).toBeGreaterThan(0.15);
  });

  it('is not the same on two steps one above the other', () => {
    let apart = 0;
    for (let wx = 0; wx < 200; wx += 1)
      apart += Math.abs(contrast(across(4, wx, 5)) - contrast(across(5, wx, 3)));
    expect(apart / 200).toBeGreaterThan(0.05);
  });

  it('has no line in it: it goes over from shade to light softly', () => {
    for (let wx = 0; wx < 100; wx += 1.3) {
      const list = across(4, wx, 5);
      for (let n = 1; n < list.length; n++)
        expect(Math.abs(list[n] - list[n - 1])).toBeLessThan(0.08);
    }
  });

  it('is on the faces alone, by the levels of the tiles about', () => {
    expect(stepLight(0, 4, 3, 3)).toBe(1);
    for (let x = 3; x < 50; x += 1.1) {
      expect(withinStep(tiles, W, H, x, 4.6, 4)).toBe(0);
      expect(withinStep(tiles, W, H, x, 5.5, 3.5)).toBeCloseTo(0.5);
    }
  });
});
