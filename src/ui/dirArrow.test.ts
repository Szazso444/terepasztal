import { describe, expect, it } from 'vitest';
import { DIRS, DIR_DX, DIR_DY, opposite } from '../engine/iso';
import { arrowPolygon, edgeMiddle, headingOf, stepVector } from './dirArrow';

describe('direction arrows on the 2:1 map', () => {
  it('a step in each direction points the way that direction runs on screen', () => {
    // north is -y: up and to the right; east is +x: down and to the right
    expect(stepVector(0)).toEqual({ x: 32, y: -16 });
    expect(stepVector(1)).toEqual({ x: 32, y: 16 });
    expect(stepVector(2)).toEqual({ x: -32, y: 16 });
    expect(stepVector(3)).toEqual({ x: -32, y: -16 });
    for (const d of DIRS) {
      const h = headingOf(d);
      expect(Math.hypot(h.x, h.y)).toBeCloseTo(1);
      const o = headingOf(opposite(d));
      expect(h.x + o.x).toBeCloseTo(0);
      expect(h.y + o.y).toBeCloseTo(0);
    }
  });

  it('an arrow tip lies ahead of its middle along its direction, the tail behind', () => {
    const at = { x: 100, y: 50 };
    for (const d of DIRS) {
      const pts = arrowPolygon(at, d, 30, 5);
      const h = headingOf(d);
      const along = (p: { x: number; y: number }) => (p.x - at.x) * h.x + (p.y - at.y) * h.y;
      const tip = pts[3];
      expect(along(tip)).toBeCloseTo(15);
      expect(along(pts[0])).toBeCloseTo(-15);
      // no point is further ahead than the tip
      for (const p of pts) expect(along(p)).toBeLessThanOrEqual(along(tip) + 1e-9);
      // the outline is symmetric about the axis
      const across = (p: { x: number; y: number }) => (p.x - at.x) * -h.y + (p.y - at.y) * h.x;
      expect(across(pts[0]) + across(pts[6])).toBeCloseTo(0);
      expect(across(pts[2]) + across(pts[4])).toBeCloseTo(0);
    }
  });

  it('the middle of an edge is half a step from the tile centre, towards that neighbour', () => {
    const c = { x: 0, y: 0 };
    for (const d of DIRS) {
      const m = edgeMiddle(c, d);
      const v = stepVector(d);
      expect(m).toEqual({ x: v.x / 2, y: v.y / 2 });
      expect(Math.sign(m.x)).toBe(Math.sign(DIR_DX[d] - DIR_DY[d]));
    }
  });
});
