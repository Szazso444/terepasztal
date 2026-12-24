import { describe, expect, it } from 'vitest';
import { BLEND_PX, edgeStrokes, outside, type Behind } from './glint';
import type { Stroke } from './wireStroke';

const box = { x0: 100, y0: -10, x1: 200, y1: 10 },
  square = [
    { x: box.x0, y: box.y0 },
    { x: box.x1, y: box.y0 },
    { x: box.x1, y: box.y1 },
    { x: box.x0, y: box.y1 },
  ],
  thing: Behind = { away: (p) => outside(p, square), box };
/** One wire told as two pictures, as two tiles of it are. */
const halves: Stroke[] = [
  {
    pts: [
      { x: 0, y: 0 },
      { x: 90, y: 0 },
    ],
    width: 1,
  },
  {
    pts: [
      { x: 90, y: 0 },
      { x: 300, y: 0 },
    ],
    width: 1,
  },
];

describe('the blend of a light edge', () => {
  it('rises and falls by steps of an eighth, with no cut, across the pictures of one wire', () => {
    const { strokes } = edgeStrokes(halves, [thing], BLEND_PX),
      solid = (x: number) =>
        Math.max(
          0,
          ...strokes
            .filter((s) => s.pts[0].x <= x && x <= s.pts[s.pts.length - 1].x)
            .map((s) => s.fade ?? 1),
        );
    for (let x = 1; x < 300; x += 1)
      expect(Math.abs(solid(x) - solid(x - 1)), `at ${x}`).toBeLessThanOrEqual(0.125 + 1e-9);
    expect(solid(150)).toBe(1);
    // gone a blend past what is behind, and no sooner than half of it
    expect(solid(100 - BLEND_PX - 4)).toBe(0);
    expect(solid(100 - BLEND_PX / 2)).toBeGreaterThan(0.25);
  });

  it('is softer and thinner over another track’s vehicle', () => {
    const own = edgeStrokes(halves, [thing], BLEND_PX).strokes,
      other = edgeStrokes(halves, [{ ...thing, other: true }], BLEND_PX).strokes,
      most = (s: Stroke[]) => Math.max(...s.map((q) => q.fade ?? 1));
    expect(most(other)).toBeCloseTo(most(own) / 2);
    for (const s of other) expect(s.width).toBeLessThan(own[0].width);
  });

  it('shows nothing where nothing is behind', () => {
    expect(edgeStrokes(halves, [], BLEND_PX).strokes).toEqual([]);
  });
});
