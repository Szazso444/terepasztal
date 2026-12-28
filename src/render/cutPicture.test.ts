import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../engine/iso';
import { hullOf, trianglesOf, within } from './cutPicture';

const p = (x: number, y: number): Vec2 => ({ x, y });
const areaOf = (shape: readonly Vec2[]) =>
  Math.abs(
    shape.reduce((n, a, i) => {
      const b = shape[(i + 1) % shape.length];
      return n + a.x * b.y - b.x * a.y;
    }, 0),
  ) / 2;
const covered = (shape: readonly Vec2[]) => {
  const t = trianglesOf(shape);
  let n = 0;
  for (let i = 0; i < t.length; i += 3)
    n += areaOf([shape[t[i]], shape[t[i + 1]], shape[t[i + 2]]]);
  return n;
};

describe('a picture drawn through an outline', () => {
  it('takes in every point it is made round, and no corner without need', () => {
    const points = [p(0, 0), p(4, 2), p(2, 1), p(0, 3), p(4, 5), p(2, 2)],
      hull = hullOf(points);
    expect(hull).toHaveLength(4);
    expect(areaOf(hull)).toBeCloseTo(12);
  });
  it('covers its outline once, a hollow one too, whichever way round it runs', () => {
    const hollow = [p(0, 0), p(6, 0), p(6, 6), p(3, 2), p(0, 6)];
    for (const shape of [hollow, [...hollow].reverse()])
      expect(covered(shape)).toBeCloseTo(areaOf(shape));
  });
  it('is cut to what lies in the picture', () => {
    const wide = [p(-10, -10), p(30, -10), p(30, 5), p(-10, 5)],
      shape = within(wide, { x: 0, y: 0, w: 8, h: 8 });
    expect(areaOf(shape)).toBeCloseTo(40);
    expect(covered(shape)).toBeCloseTo(40);
    expect(within(wide, { x: 0, y: 6, w: 8, h: 8 }).length).toBeLessThan(3);
  });
});
