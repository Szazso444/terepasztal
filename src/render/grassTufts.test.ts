import { describe, expect, it } from 'vitest';
import { buildTuftMeshes, TUFT_WIDTH } from './grassTufts';
import { Rng } from '../engine/rng';

const BLADES = [
  [-1.2, -1.5, 0.65],
  [-0.35, -0.45, 1],
  [0.45, 0.7, 0.82],
  [1.1, 1.65, 0.5],
];

function tufts(seed: number, n: number): Float32Array {
  const rng = new Rng(seed),
    r = () => rng.next();
  const a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    a[i * 4] = r() * 256;
    a[i * 4 + 1] = 8 + r() * 248;
    a[i * 4 + 2] = 2 + r() * 5;
    a[i * 4 + 3] = r() < 0.4 ? 1 : 0;
  }
  return a;
}

describe('buildTuftMeshes', () => {
  it('draws the four segments of every tuft as quads of the stroke width', () => {
    const grass = tufts(7, 60);
    const meshes = buildTuftMeshes(grass, 0xffffff);
    const next = [0, 0];
    for (let i = 0; i < grass.length; i += 4) {
      const g = grass[i + 3];
      const m = meshes[g];
      for (const [bx0, bx1, share] of BLADES) {
        const v = next[g]++ * 8;
        const q = m.positions.subarray(v, v + 8);
        const c0 = [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2];
        const c1 = [(q[4] + q[6]) / 2, (q[5] + q[7]) / 2];
        expect(c0[0]).toBeCloseTo(grass[i] + bx0, 4);
        expect(c0[1]).toBeCloseTo(grass[i + 1], 4);
        expect(c1[0]).toBeCloseTo(grass[i] + bx1, 4);
        expect(c1[1]).toBeCloseTo(grass[i + 1] - grass[i + 2] * share, 4);
        expect(Math.hypot(q[0] - q[2], q[1] - q[3])).toBeCloseTo(TUFT_WIDTH, 4);
        expect(Math.hypot(q[4] - q[6], q[5] - q[7])).toBeCloseTo(TUFT_WIDTH, 4);
        // The cross edge is perpendicular to the centre line.
        const dot = (q[0] - q[2]) * (c1[0] - c0[0]) + (q[1] - q[3]) * (c1[1] - c0[1]);
        expect(Math.abs(dot)).toBeLessThan(1e-3);
      }
    }
    for (const g of [0, 1]) {
      expect(meshes[g].positions.length / 2).toBe(next[g] * 4);
      expect(meshes[g].indices.length).toBe(next[g] * 6);
      for (const idx of meshes[g].indices) expect(idx).toBeLessThan(next[g] * 4);
    }
  });

  it('colours each group as base times tint, with the group alpha', () => {
    const tint = 0x8090a0;
    const [a, b] = buildTuftMeshes(tufts(3, 5), tint);
    const expected = (base: number[]) =>
      base.reduce(
        (acc, c, j) =>
          acc | (Math.round((c * ((tint >> (16 - j * 8)) & 255)) / 255) << (16 - j * 8)),
        0,
      );
    expect(a.colour).toBe(expected([172, 175, 84]));
    expect(b.colour).toBe(expected([131, 145, 70]));
    expect(a.alpha).toBe(0.68);
    expect(b.alpha).toBe(0.65);
  });

  it('gives an empty mesh for no tufts', () => {
    for (const m of buildTuftMeshes(new Float32Array(0), 0xffffff)) {
      expect(m.positions.length).toBe(0);
      expect(m.indices.length).toBe(0);
    }
  });
});
