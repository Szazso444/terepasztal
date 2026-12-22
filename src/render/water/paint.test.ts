import { describe, expect, it } from 'vitest';
import {
  GROUPS_RES,
  GROUP_GRID,
  GROUP_REACH,
  STONES_RES,
  floorPixels,
  groupsPixels,
  stonesPixels,
} from './bottomPaint';
import { SURFACE_SIZE, surfacePixels } from './surfacePaint';

type Sheet = { pixels: Uint8Array; w: number; h: number };
/**
 * The mean step between neighbours over the seam, and the most along any of the lines inside, for
 * channel `c`: a picture of loose groups has lines that cut through many of them.
 */
function seam({ pixels, w, h }: Sheet, c: number) {
  const at = (x: number, y: number) => pixels[(y * w + x) * 4 + c];
  let over = 0;
  const LINES = 24,
    lines = new Float64Array(LINES);
  for (let y = 0; y < h; y++) {
    over += Math.abs(at(0, y) - at(w - 1, y)) / h;
    for (let k = 1; k < LINES; k++) {
      const x = Math.floor((k * w) / LINES);
      lines[k] += Math.abs(at(x, y) - at(x - 1, y)) / h;
    }
  }
  for (let x = 0; x < w; x++) {
    over += Math.abs(at(x, 0) - at(x, h - 1)) / w;
    for (let k = 1; k < LINES; k++) {
      const y = Math.floor((k * h) / LINES);
      lines[k] += Math.abs(at(x, y) - at(x, y - 1)) / w;
    }
  }
  return { over, inside: Math.max(...lines) };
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
        expect(over, `${name} ${c}`).toBeLessThan(inside * 1.2 + 1);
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

  it('give every point of a stone the same group, so it shows whole or not at all', () => {
    // as the shader reads it: the way to the middle, rounded to the grid the middles lie on
    const groups = groupsPixels(),
      ratio = GROUPS_RES / STONES_RES,
      middle = (x: number, y: number) => {
        const u = Math.min(groups.w - 1, Math.floor(x * ratio)),
          v = Math.min(groups.h - 1, Math.floor(y * ratio)),
          o = (v * groups.w + u) * 4,
          sx = (u + 0.5) / GROUPS_RES + (groups.pixels[o] / 255 - 0.5) * 2 * GROUP_REACH,
          sy = (v + 0.5) / GROUPS_RES + (groups.pixels[o + 1] / 255 - 0.5) * 2 * GROUP_REACH;
        return [
          Math.round((sx / 64 + sy / 32) * GROUP_GRID),
          Math.round((sy / 32 - sx / 64) * GROUP_GRID),
        ].join();
      };
    const { pixels, w, h } = stones;
    let covered = 0,
      split = 0;
    for (let y = 1; y < h; y++)
      for (let x = 1; x < w; x++) {
        const o = (y * w + x) * 4;
        if (!pixels[o + 1] || !pixels[o - 3]) continue;
        covered++;
        if (middle(x, y) !== middle(x - 1, y)) split++;
      }
    expect(covered).toBeGreaterThan(w * h * 0.02);
    expect(split).toBe(0);
  });
});
