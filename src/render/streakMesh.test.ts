import { describe, expect, it } from 'vitest';
import {
  QUAD_INDICES,
  QUAD_VERTICES,
  SEGMENT_INDICES,
  SEGMENT_VERTICES,
  StreakBatch,
} from './streakMesh';

const at = (b: StreakBatch, v: number) => [b.positions[v * 2], b.positions[v * 2 + 1]];

describe('StreakBatch', () => {
  it('a segment is six vertices and four triangles', () => {
    const b = new StreakBatch();
    b.segment(0, 0, 10, 0, 2);
    expect(b.vertices).toBe(SEGMENT_VERTICES);
    expect(b.indexCount).toBe(SEGMENT_INDICES);
    b.quad(0, 0, 1, 0, 1, 1, 0, 1);
    expect(b.vertices).toBe(SEGMENT_VERTICES + QUAD_VERTICES);
    expect(b.indexCount).toBe(SEGMENT_INDICES + QUAD_INDICES);
  });

  it('the sides lie half the width off the line along its normal, whatever its heading', () => {
    for (const [x1, y1] of [
      [10, 0],
      [0, -7],
      [3, 4],
      [-6, 2.5],
    ]) {
      const b = new StreakBatch();
      const width = 1.9;
      b.segment(1, 2, 1 + x1, 2 + y1, width);
      const len = Math.hypot(x1, y1);
      const [ux, uy] = [x1 / len, y1 / len];
      const [p, q] = [at(b, 1), at(b, 2)];
      expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeCloseTo(width, 5);
      expect((p[0] + q[0]) / 2).toBeCloseTo(1, 5);
      expect((p[1] + q[1]) / 2).toBeCloseTo(2, 5);
      // across the line, so perpendicular to its direction
      expect((p[0] - q[0]) * ux + (p[1] - q[1]) * uy).toBeCloseTo(0, 5);
      const [r, s] = [at(b, 3), at(b, 4)];
      expect((r[0] + s[0]) / 2).toBeCloseTo(1 + x1, 5);
      // the tips are half a width beyond the ends along the line
      const tip = at(b, 5);
      expect((tip[0] - 1 - x1) * ux + (tip[1] - 2 - y1) * uy).toBeCloseTo(width / 2, 5);
    }
  });

  it('a zero-length segment is a finite dot', () => {
    const b = new StreakBatch();
    b.segment(5, 5, 5, 5, 1);
    for (let i = 0; i < b.vertices * 2; i++) expect(Number.isFinite(b.positions[i])).toBe(true);
  });

  it('a quad keeps its corners and a triangulation of them', () => {
    const b = new StreakBatch();
    b.quad(0, 0, 4, 0, 4, 3, 0, 3);
    expect(Array.from(b.positions.subarray(0, 8))).toEqual([0, 0, 4, 0, 4, 3, 0, 3]);
    expect(Array.from(b.indices.subarray(0, 6))).toEqual([0, 1, 2, 0, 2, 3]);
  });

  it('keeps its arrays when refilled smaller, and zeroes what the last fill left', () => {
    const b = new StreakBatch(16);
    for (let i = 0; i < 40; i++) b.segment(i, 0, i + 1, 1, 1);
    b.finish();
    const { positions, indices, uvs } = b;
    const first = b.indexCount;
    b.reset();
    b.segment(0, 0, 1, 1, 1);
    b.finish();
    expect(b.positions).toBe(positions);
    expect(b.indices).toBe(indices);
    expect(b.uvs).toBe(uvs);
    expect(b.grew).toBe(true);
    expect(b.touched).toBe(first);
    for (let i = SEGMENT_INDICES; i < first; i++) expect(b.indices[i]).toBe(0);
    b.reset();
    b.segment(0, 0, 1, 1, 1);
    b.finish();
    expect(b.touched).toBe(first);
  });

  it('uploads over a long fill even when an empty one, never drawn, came between', () => {
    // an empty batch hides its mesh, so its zeroed tail never reaches the GPU: the next short fill
    // has to cover the long one again or its old streaks show with the new ones
    const b = new StreakBatch(256);
    for (let i = 0; i < 20; i++) b.segment(i, 0, i + 1, 1, 1);
    b.finish();
    const long = b.indexCount;
    b.reset();
    b.finish();
    b.reset();
    b.segment(0, 0, 1, 1, 1);
    b.finish();
    expect(b.touched).toBe(long);
    for (let i = SEGMENT_INDICES; i < long; i++) expect(b.indices[i]).toBe(0);
  });

  it('grows by doubling, keeps what was written and allocates nothing in steady state', () => {
    const b = new StreakBatch(8);
    const sizes = new Set<number>();
    for (let i = 0; i < 100; i++) {
      b.segment(i, i, i + 2, i, 1);
      sizes.add(b.positions.length);
    }
    for (const n of sizes) expect(Math.log2(n / 16) % 1).toBe(0);
    expect(b.indices.length).toBeGreaterThanOrEqual(b.indexCount);
    expect(b.positions[SEGMENT_VERTICES * 2 * 99 + 2]).toBeCloseTo(99, 5);
    b.finish();
    b.grew = false;
    const held = [b.positions, b.indices];
    for (let round = 0; round < 3; round++) {
      b.reset();
      for (let i = 0; i < 100; i++) b.segment(i, i, i + 2, i, 1);
      b.finish();
    }
    expect([b.positions, b.indices]).toEqual(held);
    expect(b.grew).toBe(false);
  });
});
