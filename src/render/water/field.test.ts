import { describe, expect, it } from 'vitest';
import { emptyMap } from '../../world/mapgen';
import { Biome, Terrain, type GameMap } from '../../world/tiles';
import { FAR, FIELD_RES, NEAR, WAY_RES, buildField, nearestShore, type WaterField } from './field';
import { shoreOf } from './shore';

const N = 40;
/** A round island of `ground` in the sea, and its middle. */
function island(ground: Terrain, r = 4): GameMap {
  const m = emptyMap(9, N, N, Terrain.Water, 60, -40);
  m.biome.fill(Biome.Ocean);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++)
      if (Math.hypot(x - 20, y - 20) <= r) {
        m.terrain[y * N + x] = ground;
        m.biome[y * N + x] = ground === Terrain.Sand ? Biome.Beach : Biome.Plains;
      }
  return m;
}
const texel = (f: WaterField, x: number, y: number) =>
  (Math.floor((y + 0.5) * FIELD_RES) * f.w * FIELD_RES + Math.floor((x + 0.5) * FIELD_RES)) * 4;
/** The mean of a channel of `plane` over the ring `d` tiles from the island's middle. */
function ring(f: WaterField, plane: 'near' | 'lie', channel: number, d: number) {
  let sum = 0;
  for (let k = 0; k < 64; k++) {
    const a = (k / 64) * Math.PI * 2;
    sum += f[plane][texel(f, 20 + d * Math.cos(a), 20 + d * Math.sin(a)) + channel];
  }
  return sum / 64 / 255;
}

describe('the distance to a shore', () => {
  it('is the straight way to the nearest crossing, on both sides', () => {
    // a disc: the way to its rim is known everywhere
    const W = 96,
      side = Float32Array.from(
        { length: W * W },
        (_, k) => Math.hypot((k % W) - 47.3, Math.floor(k / W) - 48.6) - 20,
      ),
      near = nearestShore(side, W, W, 64);
    for (let k = 0; k < W * W; k++)
      expect(Math.abs(near.d[k] - Math.abs(side[k])), `texel ${k}`).toBeLessThan(0.6);
  });

  it('has none where there is no shore', () => {
    expect(
      nearestShore(new Float32Array(64).fill(1), 8, 8, 64).d.every((d) => d === Infinity),
    ).toBe(true);
  });
});

describe("the water's field", () => {
  it('is nothing on a map without water', () => {
    expect(buildField(emptyMap(1, 16, 16, Terrain.Grass))).toBeNull();
  });

  it('has the painted shore line where its signed distance turns, and is clipped at its reach', () => {
    const m = island(Terrain.Sand),
      f = buildField(m)!,
      shore = shoreOf(m);
    for (let y = 8; y < 32; y += 0.29)
      for (let x = 8; x < 32; x += 0.31) {
        // at the texel's own point
        const i = Math.floor((x + 0.5) * FIELD_RES),
          j = Math.floor((y + 0.5) * FIELD_RES),
          side = shore.line((i + 0.5) / FIELD_RES - 0.5, (j + 0.5) / FIELD_RES - 0.5),
          d = (f.near[(j * N * FIELD_RES + i) * 4] / 255 - 0.5) * 2 * NEAR;
        if (Math.abs(side) > 0.03) expect(d > 0, `${x},${y}`).toBe(side > 0);
        expect(Math.abs(d)).toBeLessThanOrEqual(NEAR + 0.02);
      }
    expect(f.near[texel(f, 20, 20)]).toBe(0);
    expect(f.near[texel(f, 1, 1)]).toBe(255);
  });

  it('deepens from the shore outward to the open sea', () => {
    const f = buildField(island(Terrain.Sand))!;
    const depths = [5, 6, 7, 8, 9, 11, 13].map((d) => ring(f, 'near', 2, d));
    for (let k = 1; k < depths.length; k++) expect(depths[k]).toBeGreaterThan(depths[k - 1]);
    expect(depths[0]).toBeLessThan(0.3);
    expect(depths.at(-1)).toBeGreaterThan(0.95);
    // the distance itself, out to where it is clipped
    expect(ring(f, 'near', 1, 8.5) * FAR).toBeGreaterThan(3);
  });

  it('has a wide shelf off sand and a narrow one off rock', () => {
    const sand = buildField(island(Terrain.Sand))!,
      rock = buildField(island(Terrain.Rock))!,
      reach = (f: WaterField) => {
        let d = 4;
        while (d < 14 && ring(f, 'near', 2, d) < 0.8) d += 0.1;
        return d - 4.5;
      };
    expect(reach(sand)).toBeGreaterThan(2.5);
    expect(reach(rock)).toBeLessThan(reach(sand) * 0.75);
    expect(ring(sand, 'lie', 0, 6)).toBeGreaterThan(0.8);
    expect(ring(rock, 'lie', 1, 6)).toBeGreaterThan(0.8);
  });

  it('knows a lake from the sea, and a river from both', () => {
    const m = emptyMap(9, N, N, Terrain.Grass);
    m.flowDir = new Uint8Array(N * N);
    for (let y = 5; y < 15; y++)
      for (let x = 5; x < 15; x++) {
        m.terrain[y * N + x] = Terrain.Water;
        m.biome[y * N + x] = Biome.Lake;
        m.terrain[(y + 20) * N + x + 20] = Terrain.Water;
        m.biome[(y + 20) * N + x + 20] = Biome.Ocean;
      }
    // out of the lake to the east
    for (let x = 15; x < 30; x++) {
      m.terrain[10 * N + x] = Terrain.Water;
      m.flowDir[10 * N + x] = 2;
    }
    const f = buildField(m)!;
    expect(f.lie[texel(f, 10, 10) + 2]).toBeGreaterThan(250);
    expect(f.lie[texel(f, 30, 30) + 2]).toBeLessThan(5);
    expect(f.near[texel(f, 10, 10) + 3]).toBe(0);
    expect(f.near[texel(f, 22, 10) + 3]).toBe(255);
    // the mouth turns from the one to the other over a stretch, never at once
    let last = 0;
    for (let x = 13; x < 18; x += 1 / FIELD_RES) {
      const share = f.near[texel(f, x, 10) + 3];
      expect(share).toBeGreaterThanOrEqual(last);
      expect(share - last).toBeLessThan(90);
      last = share;
    }
  });

  it('keeps the bottom of a lake in sight, however wide it is, and not that of the sea', () => {
    const deepest = (biome: Biome) => {
      const m = emptyMap(9, N, N, Terrain.Water);
      m.biome.fill(biome);
      for (let k = 0; k < N; k++)
        for (const i of [k, k * N, k * N + N - 1, (N - 1) * N + k]) m.terrain[i] = Terrain.Grass;
      return buildField(m)!.near.reduce((d, v, k) => (k % 4 === 2 && v > d ? v : d), 0);
    };
    expect(deepest(Biome.Lake)).toBeLessThan(230);
    expect(deepest(Biome.Ocean)).toBe(255);
  });

  it('points to the shore', () => {
    const f = buildField(island(Terrain.Sand))!;
    for (let k = 0; k < 32; k++) {
      const a = (k / 32) * Math.PI * 2,
        x = 20 + 7 * Math.cos(a),
        y = 20 + 7 * Math.sin(a),
        o = (Math.floor((y + 0.5) * WAY_RES) * N * WAY_RES + Math.floor((x + 0.5) * WAY_RES)) * 4,
        dx = (f.way[o] / 255) * 2 - 1,
        dy = (f.way[o + 1] / 255) * 2 - 1;
      expect(-(dx * Math.cos(a) + dy * Math.sin(a)), `at ${k}/32`).toBeGreaterThan(0.6);
    }
  });

  it('hides what a nearer bank hides, and shows the rest', () => {
    const m = island(Terrain.Sand),
      f = buildField(m, {
        over: (x) => (x > 10 ? 6 : -4),
        screened: (x, y) => x >= 9 && x <= 11 && y === 5,
        lag: () => 0,
      })!;
    expect(f.lie[texel(f, 11, 5) + 3]).toBeLessThan(100);
    expect(f.lie[texel(f, 9, 5) + 3]).toBeGreaterThan(160);
    expect(f.lie[texel(f, 20, 5) + 3]).toBe(255);
  });
});
