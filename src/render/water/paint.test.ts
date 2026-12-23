import { describe, expect, it } from 'vitest';
import { floorPixels, stonesPixels } from './bottomPaint';
import { SURFACE_SIZE, surfacePixels } from './surfacePaint';

type Sheet = { pixels: Uint8Array; w: number; h: number };
/** The mean step between neighbours over the seam, and that inside, for channel `c`. */
function seam({ pixels, w, h }: Sheet, c: number) {
  const at = (x: number, y: number) => pixels[(y * w + x) * 4 + c];
  let over = 0,
    inside = 0;
  for (let y = 0; y < h; y++) {
    over += Math.abs(at(0, y) - at(w - 1, y)) / h;
    for (const x of [w >> 2, w >> 1, (3 * w) >> 2]) inside += Math.abs(at(x, y) - at(x - 1, y)) / h;
  }
  for (let x = 0; x < w; x++) {
    over += Math.abs(at(x, 0) - at(x, h - 1)) / w;
    for (const y of [h >> 2, h >> 1, (3 * h) >> 2]) inside += Math.abs(at(x, y) - at(x, y - 1)) / w;
  }
  return { over, inside: inside / 3 };
}

const stones = stonesPixels(),
  floor = floorPixels(),
  waves: Sheet = { pixels: surfacePixels(), w: SURFACE_SIZE, h: SURFACE_SIZE };

describe("the water's painted sheets", () => {
  it('repeat both ways without a seam', () => {
    for (const [name, sheet, channels] of [
      ['stones', stones, [0, 1, 3]],
      ['floor', floor, [0, 1, 2]],
      ['waves', waves, [0, 1, 2, 3]],
    ] as [string, Sheet, number[]][])
      for (const c of channels) {
        const { over, inside } = seam(sheet, c);
        expect(over, `${name} ${c}`).toBeLessThan(inside * 2.5 + 1);
      }
  });

  it('keep what is even about the middle, so nothing they shade grows lighter or darker', () => {
    const mean = ({ pixels }: Sheet, c: number) => {
      let sum = 0;
      for (let k = c; k < pixels.length; k += 4) sum += pixels[k];
      return sum / (pixels.length / 4) / 255;
    };
    expect(mean(waves, 0)).toBeCloseTo(0.5, 1);
    expect(mean(waves, 3)).toBeCloseTo(0.5, 1);
    expect(mean(floor, 2)).toBeCloseTo(0.5, 1);
  });

  it('show a stone and all its texels from one share of rock on', () => {
    // the threshold is one number round every texel of a stone, or it would come in in pieces
    const { pixels, w, h } = stones;
    let covered = 0,
      split = 0;
    for (let y = 1; y < h; y++)
      for (let x = 1; x < w; x++) {
        const o = (y * w + x) * 4;
        if (!pixels[o + 1] || !pixels[o - 3]) continue;
        covered++;
        if (pixels[o + 2] !== pixels[o - 2]) split++;
      }
    expect(covered).toBeGreaterThan(w * h * 0.02);
    // the outliers of a group may reach over into the next one's part
    expect(split / covered).toBeLessThan(0.01);
  });
});
