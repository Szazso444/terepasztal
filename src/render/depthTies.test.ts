import { describe, expect, it } from 'vitest';
import { TIE_STEP, inFront, tieOffsets, type Footprint } from './depthTies';

const box = (x: number, y: number, w: number, h: number): Footprint => ({
  x0: x,
  y0: y,
  x1: x + w,
  y1: y + h,
});
/** the depth key a building is sorted by: its front tile's sum */
const key = (f: Footprint) => f.x1 - 1 + (f.y1 - 1);

describe('depth ties', () => {
  it('puts a depot over the warehouse behind it, whichever was placed last', () => {
    // the critic scene: a narrow depot of 2 x 1 at (79,79), a warehouse of 2 x 1 at (80,78);
    // their front tiles (80,79) and (81,78) share a key
    const depot = box(79, 79, 2, 1);
    const warehouse = box(80, 78, 2, 1);
    expect(key(depot)).toBe(key(warehouse));
    for (const feet of [
      [depot, warehouse],
      [warehouse, depot],
    ]) {
      const off = tieOffsets(feet);
      const d = off[feet.indexOf(depot)];
      const w = off[feet.indexOf(warehouse)];
      expect(d).toBeGreaterThan(w);
    }
  });

  it('puts the one that stands nearer along x over a taller one beside it', () => {
    // 1 x 2 along y at (79,78) and 1 x 1 at (80,78): the second stands east of the first, in front
    // of the part of its east wall that it faces
    const tall = box(79, 78, 1, 2);
    const small = box(80, 78, 1, 1);
    expect(key(tall)).toBe(key(small));
    const off = tieOffsets([tall, small]);
    expect(off[1]).toBeGreaterThan(off[0]);
  });

  it('keeps two that only touch at a corner where they are', () => {
    // each is in front along one axis: side by side, nothing to decide
    const a = box(10, 11, 1, 1);
    const b = box(11, 10, 1, 1);
    expect(inFront(a, b)).toBe(true);
    expect(inFront(b, a)).toBe(true);
    expect(tieOffsets([a, b])).toEqual([0, 0]);
  });

  it('is the same for any order of the group, and stays inside one layer', () => {
    const feet = [box(79, 79, 2, 1), box(80, 78, 2, 1), box(82, 77, 1, 1), box(79, 80, 1, 1)];
    expect(new Set(feet.map(key)).size).toBe(1);
    const base = tieOffsets(feet);
    for (const shift of [1, 2, 3]) {
      const turned = [...feet.slice(shift), ...feet.slice(0, shift)];
      const off = tieOffsets(turned);
      for (let i = 0; i < feet.length; i++)
        expect(off[(i - shift + feet.length) % feet.length]).toBeCloseTo(base[i], 12);
    }
    for (const o of base) {
      expect(o).toBeGreaterThanOrEqual(0);
      expect(o).toBeLessThan(1);
    }
    // a step is wider than the 0.02 that a window light or a yard is drawn above its building
    expect(TIE_STEP).toBeGreaterThan(0.02);
  });

  it('never orders a pair against what the camera sees, over a field of boxes', () => {
    // every pair of non-overlapping boxes with one key: when exactly one is in front of the other
    // by the camera's side, it is the one raised more
    const boxes: Footprint[] = [];
    for (let x = 0; x < 6; x++)
      for (let y = 0; y < 6; y++)
        for (const [w, h] of [
          [1, 1],
          [2, 1],
          [1, 2],
          [2, 2],
        ])
          boxes.push(box(x, y, w, h));
    let pairs = 0;
    for (const a of boxes)
      for (const b of boxes) {
        if (a === b || key(a) !== key(b) || inFront(a, b) === inFront(b, a)) continue;
        const [front, back] = inFront(a, b) ? [a, b] : [b, a];
        const off = tieOffsets([front, back]);
        expect(off[0]).toBeGreaterThan(off[1]);
        pairs++;
      }
    expect(pairs).toBeGreaterThan(100);
  });
});
