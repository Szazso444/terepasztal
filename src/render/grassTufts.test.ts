import { describe, expect, it } from 'vitest';
import { buildTuftMeshes, joinTufts, TUFT_ALPHA, TUFT_COLOURS, TUFT_WIDTH } from './grassTufts';
import { Material } from './landscapeModel';
import { Rng } from '../engine/rng';

/** Blades of a tuft, how far to a side one may stand and lean (px, share of the length). */
const BLADES = 4,
  ASIDE = 1.65 * 1.5 + 1e-3,
  LEAN = 0.6 + 1e-3;

/** the grounds that grow tufts, and one that grows none */
const GROUNDS = [...TUFT_COLOURS.map(([ground]) => ground), Material.Sand];

function tufts(seed: number, n: number): Float32Array {
  const rng = new Rng(seed),
    r = () => rng.next();
  const a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    a[i * 4] = r() * 256;
    a[i * 4 + 1] = 8 + r() * 248;
    a[i * 4 + 2] = 2 + r() * 5;
    a[i * 4 + 3] = GROUNDS[Math.floor(r() * GROUNDS.length)];
  }
  return a;
}

describe('buildTuftMeshes', () => {
  it('draws the four segments of every tuft as quads of the stroke width', () => {
    const grass = tufts(7, 60);
    const meshes = buildTuftMeshes(grass, 0xffffff);
    const next = meshes.map(() => 0),
      shapes = new Set<string>();
    for (let i = 0; i < grass.length; i += 4) {
      const g = GROUNDS.indexOf(grass[i + 3]);
      if (g === meshes.length) continue; // sand: no tufts
      const m = meshes[g];
      for (let blade = 0; blade < BLADES; blade++) {
        const v = next[g]++ * 8;
        const q = m.positions.subarray(v, v + 8);
        const c0 = [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2];
        const c1 = [(q[4] + q[6]) / 2, (q[5] + q[7]) / 2];
        const up = c0[1] - c1[1],
          long = grass[i + 2];
        expect(Math.abs(c0[0] - grass[i])).toBeLessThan(ASIDE);
        expect(c0[1]).toBeCloseTo(grass[i + 1], 4);
        expect(Math.abs(c1[0] - grass[i])).toBeLessThan(ASIDE + LEAN * long);
        expect(up).toBeGreaterThan(0);
        expect(up).toBeLessThanOrEqual(long + 1e-3);
        shapes.add((up / long).toFixed(3));
        expect(Math.hypot(q[0] - q[2], q[1] - q[3])).toBeCloseTo(TUFT_WIDTH, 4);
        expect(Math.hypot(q[4] - q[6], q[5] - q[7])).toBeCloseTo(TUFT_WIDTH, 4);
        // The cross edge is perpendicular to the centre line.
        const dot = (q[0] - q[2]) * (c1[0] - c0[0]) + (q[1] - q[3]) * (c1[1] - c0[1]);
        expect(Math.abs(dot)).toBeLessThan(1e-3);
      }
    }
    // no stamp: the blades are of all heights
    expect(shapes.size).toBeGreaterThan(60);
    for (let g = 0; g < meshes.length; g++) {
      expect(next[g]).toBeGreaterThan(0);
      expect(meshes[g].positions.length / 2).toBe(next[g] * 4);
      expect(meshes[g].indices.length).toBe(next[g] * 6);
      for (const idx of meshes[g].indices) expect(idx).toBeLessThan(next[g] * 4);
    }
  });

  it("colours each ground's tufts as its own colour times the tint", () => {
    const tint = 0x8090a0;
    const expected = (base: readonly number[]) =>
      base.reduce(
        (acc, c, j) =>
          acc | (Math.round((c * ((tint >> (16 - j * 8)) & 255)) / 255) << (16 - j * 8)),
        0,
      );
    const meshes = buildTuftMeshes(tufts(3, 5), tint);
    expect(meshes.map((m) => m.colour)).toEqual(TUFT_COLOURS.map(([, base]) => expected(base)));
    for (const m of meshes) expect(m.alpha).toBe(TUFT_ALPHA);
  });

  it('joins the grounds of a chunk into one mesh that is the same blades in the same colours', () => {
    const meshes = buildTuftMeshes(tufts(9, 80), 0xe0ffd0),
      field = joinTufts(meshes)!;
    let k = 0;
    for (const m of meshes)
      for (const i of m.indices) {
        const v = field.indices[k++];
        expect(field.positions.slice(v * 2, v * 2 + 2)).toEqual(
          m.positions.slice(i * 2, i * 2 + 2),
        );
        expect(field.sway.slice(v * 3, v * 3 + 3)).toEqual(m.sway.slice(i * 3, i * 3 + 3));
        const [r, g, b] = field.colours.slice(v * 4, v * 4 + 3);
        expect((r << 16) | (g << 8) | b).toBe(m.colour);
      }
    expect(k).toBe(field.indices.length);
    expect(joinTufts(buildTuftMeshes(new Float32Array(0), 0xffffff))).toBeNull();
  });

  it('gives an empty mesh for no tufts', () => {
    for (const m of buildTuftMeshes(new Float32Array(0), 0xffffff)) {
      expect(m.positions.length).toBe(0);
      expect(m.indices.length).toBe(0);
    }
  });
});
